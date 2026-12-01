import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  addFinding, authorize, buildRunRecord, buildTaskHandoff, captureWorktree, checkHandoffDocument, compareToBaseline,
  createTaskRecord, emptyTaskReview, evaluateAcceptance, gitClient, linkCheckEvidence, recordDecision, setBaseline,
  setFindingStatus, validateTaskReview, type ProjectConfig, type TaskRecord, type TaskReviewRecord,
} from '../index.js';

const RUN = 'run-00000000-0000-4000-8000-000000000001';
const now = new Date('2026-12-01T00:00:00.000Z');

function sh(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function task(checks = ['Unit tests pass', 'Cancelling twice fails']): TaskRecord {
  const created = createTaskRecord({ id: 'task-review', projectId: 'demo', title: 'Add cancellation', acceptanceChecks: checks }, now);
  assert.ok(created.valid);
  return created.record;
}

function ok(result: ReturnType<typeof validateTaskReview>): TaskReviewRecord {
  assert.ok(result.valid, JSON.stringify(!result.valid && result.issues));
  return result.record;
}

test('a working-tree snapshot hashes changed files, skips secrets and AX records, and compares with a baseline', async t => {
  const base = await mkdtemp(join(tmpdir(), 'ax-baseline-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  sh(base, 'init', '-q', '-b', 'main');
  sh(base, 'config', 'user.name', 'AX Test');
  sh(base, 'config', 'user.email', 'ax@example.invalid');
  sh(base, 'config', 'commit.gpgsign', 'false');
  await writeFile(join(base, 'a.ts'), 'a\n');
  await writeFile(join(base, 'b.ts'), 'b\n');
  sh(base, 'add', '--', 'a.ts', 'b.ts');
  sh(base, 'commit', '-q', '-m', 'initial');

  // Already changed before the baseline.
  await writeFile(join(base, 'a.ts'), 'a changed before\n');
  await writeFile(join(base, '.env'), 'TOKEN=not-read\n');
  const git = gitClient(base);
  const first = await captureWorktree(git);
  assert.ok(first.ok);
  const baseline = first.snapshot;
  assert.equal(baseline.files.find(file => file.path === '.env')?.digest, 'secret-skipped');
  assert.match(baseline.files.find(file => file.path === 'a.ts')?.digest ?? '', /^sha256:[0-9a-f]{64}$/);

  // Unchanged tree, same fingerprint; an AX run record does not change it.
  await mkdir(join(base, '.ax', 'runs'), { recursive: true });
  await writeFile(join(base, '.ax', 'runs', 'run-x.json'), '{}');
  const again = await captureWorktree(git);
  assert.ok(again.ok);
  assert.equal(again.snapshot.fingerprint, baseline.fingerprint);

  // After the baseline: a new file, a.ts changed again, b.ts edited for the first time.
  await writeFile(join(base, 'new.ts'), 'new\n');
  await writeFile(join(base, 'b.ts'), 'b changed\n');
  const later = await captureWorktree(git);
  assert.ok(later.ok);
  assert.notEqual(later.snapshot.fingerprint, baseline.fingerprint);
  let comparison = compareToBaseline(baseline, later.snapshot);
  assert.equal(comparison.files['new.ts'], 'since-baseline');
  assert.equal(comparison.files['b.ts'], 'since-baseline');
  assert.equal(comparison.files['a.ts'], 'unchanged-since-baseline');
  assert.deepEqual(comparison.uncompared, ['.env']);
  assert.equal(comparison.headMoved, false);

  await writeFile(join(base, 'a.ts'), 'a changed after\n');
  const last = await captureWorktree(git);
  assert.ok(last.ok);
  comparison = compareToBaseline(baseline, last.snapshot);
  assert.equal(comparison.files['a.ts'], 'changed-again');

  // Reverting a pre-existing change clears it from the comparison.
  await writeFile(join(base, 'a.ts'), 'a\n');
  const reverted = await captureWorktree(git);
  assert.ok(reverted.ok);
  assert.deepEqual(compareToBaseline(baseline, reverted.snapshot).cleared, ['a.ts']);
});

test('a snapshot refuses a directory that is not the repository root', async t => {
  const base = await mkdtemp(join(tmpdir(), 'ax-baseline-nested-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  sh(base, 'init', '-q', '-b', 'main');
  await mkdir(join(base, 'sub'));
  const read = await captureWorktree(gitClient(join(base, 'sub')));
  assert.deepEqual(read, { ok: false, reason: 'repository-root-mismatch' });
});

test('findings are validated, numbered and resolved; blocking findings prevent acceptance', () => {
  let review = emptyTaskReview('task-review', now);
  assert.ok(!addFinding(review, { severity: 'blocking', text: ' ' }, now).valid);
  assert.ok(!addFinding(review, { severity: 'urgent', text: 'x' }, now).valid);
  assert.ok(!addFinding(review, { severity: 'note', text: 'x', line: 3 }, now).valid, 'a line needs a file');
  review = ok(addFinding(review, { severity: 'blocking', text: 'Double cancel is not rejected', path: 'src/order.ts', line: 42 }, now));
  review = ok(addFinding(review, { severity: 'note', text: 'Name is unclear' }, now));
  assert.deepEqual(review.findings.map(finding => finding.id), ['finding-1', 'finding-2']);

  const current = task(['Unit tests pass']);
  const run = { id: 'run-1', current: true, gates: [{ stage: 'unit-test', outcome: 'passed' }] };
  review = ok(linkCheckEvidence(review, current, 'check-1', 'unit-test', now));
  let acceptance = evaluateAcceptance(current, review, run);
  assert.equal(acceptance.openBlockingFindings, 1);
  assert.ok(acceptance.blockers.some(blocker => /blocking finding/.test(blocker)));
  assert.ok(!recordDecision(review, { outcome: 'accepted' }, acceptance, { runId: null, fingerprint: null }, now).valid);

  review = ok(setFindingStatus(review, 'finding-1', 'resolved', now));
  assert.equal(review.findings[0]?.resolvedAt, now.toISOString());
  acceptance = evaluateAcceptance(current, review, run);
  assert.deepEqual(acceptance.blockers, []);
  assert.equal(acceptance.verifiedByEvidence, true);
  const decided = ok(recordDecision(review, { outcome: 'accepted' }, acceptance, { runId: null, fingerprint: null }, now));
  assert.equal(decided.decision?.verifiedByEvidence, true);
});

test('a check is verified only by a current recorded run, never by a person record or a stale run', () => {
  const current = task();
  let review = ok(linkCheckEvidence(emptyTaskReview('task-review', now), current, 'check-1', 'unit-test', now));
  assert.ok(!linkCheckEvidence(review, current, 'check-9', 'unit-test', now).valid);

  // No run: the linked check is unrun, the unlinked one keeps the person's state (unrun).
  let evaluation = evaluateAcceptance(current, review, null);
  assert.deepEqual(evaluation.checks.map(item => [item.source, item.verdict]), [['evidence', 'unrun'], ['recorded', 'unrun']]);

  // A stale run never counts, even if its gate passed.
  evaluation = evaluateAcceptance(current, review, { id: 'run-1', current: false, gates: [{ stage: 'unit-test', outcome: 'passed' }] });
  assert.equal(evaluation.checks[0]?.verdict, 'stale');
  assert.ok(evaluation.blockers.some(blocker => /does not match/.test(blocker)));

  // A failing gate fails the check.
  evaluation = evaluateAcceptance(current, review, { id: 'run-1', current: true, gates: [{ stage: 'unit-test', outcome: 'timed-out' }] });
  assert.equal(evaluation.checks[0]?.verdict, 'failed');

  // A passing current gate plus a person's "passed" record: acceptable, but not verified by evidence.
  const recorded: TaskRecord = { ...current, acceptanceChecks: current.acceptanceChecks.map(item => ({ ...item, state: 'passed' })) };
  evaluation = evaluateAcceptance(recorded, review, { id: 'run-1', current: true, gates: [{ stage: 'unit-test', outcome: 'passed' }] });
  assert.deepEqual(evaluation.blockers, []);
  assert.equal(evaluation.verifiedByEvidence, false);
  review = ok(recordDecision(review, { outcome: 'accepted' }, evaluation, { runId: null, fingerprint: null }, now));
  assert.equal(review.decision?.verifiedByEvidence, false);

  // No checks at all cannot be accepted; requesting changes needs a note.
  const none = task([]);
  const empty = evaluateAcceptance(none, emptyTaskReview('task-review', now), null);
  assert.ok(empty.blockers.includes('Add at least one acceptance check.'));
  assert.ok(!recordDecision(review, { outcome: 'changes-requested' }, empty, { runId: null, fingerprint: null }, now).valid);
  assert.ok(recordDecision(review, { outcome: 'changes-requested', note: 'Handle SHIPPED' }, empty, { runId: null, fingerprint: null }, now).valid);
});

test('the workbench actor may run declared tests and nothing that writes to Git or deploys', () => {
  const project = { tools: { codebase: { enabled: true }, github: { enabled: true }, postgres: { enabled: false }, docs: { enabled: true } } } as unknown as ProjectConfig;
  const actor = { kind: 'human-workbench' } as const;
  assert.equal(authorize({ actor, capability: 'run_tests', project }).outcome, 'allowed');
  for (const capability of ['commit_worktree', 'push_working_branch', 'create_pull_request', 'staging_deploy', 'production_deploy']) {
    assert.equal(authorize({ actor, capability, project }).outcome, 'denied', capability);
  }
  const record = buildRunRecord({
    project: 'demo', profile: 'harness-tooling', actor,
    execution: {
      startedAt: now.toISOString(), finishedAt: now.toISOString(), durationMs: 0, executed: false, denied: false,
      authorization: { outcome: 'allowed', capability: { id: 'run_tests' } as never }, gates: [], finalStatus: 'incomplete',
    },
  });
  assert.ok(record.valid, JSON.stringify(!record.valid && record.issues));
  assert.deepEqual(record.record.kind === 'recorded' && record.record.actor, { kind: 'human-workbench' });
});

test('a task handoff keeps repository facts, recorded evidence and assistant claims apart', () => {
  const current = task(['Unit tests pass']);
  let review = ok(linkCheckEvidence(emptyTaskReview('task-review', now), current, 'check-1', 'unit-test', now));
  review = ok(addFinding(review, { severity: 'should-fix', text: 'Add a log line', path: 'src/order.ts' }, now));
  const run = { id: 'run-1', current: true, gates: [{ stage: 'unit-test', outcome: 'passed' }] };
  const acceptance = evaluateAcceptance(current, review, run);
  review = ok(recordDecision(review, { outcome: 'accepted', note: 'Looks right' }, acceptance, { runId: RUN, fingerprint: null }, now));

  const handoff = buildTaskHandoff({
    task: current,
    review,
    acceptance,
    sessions: [{
      result: {
        goal: 'g', status: 'complete', completed: ['Implemented cancel()'], changedFiles: ['src/order.ts'], decisions: [],
        blockers: [], failedAttempts: ['Tried a flag first'], nextSteps: [], validation: ['All tests pass'],
        proposedChecks: [], producedAt: now.toISOString(), claimsVerified: false,
      },
    } as never],
    changedFiles: ['src/order.ts', 'test/order.test.ts'],
    baselineAt: now.toISOString(),
    run: { id: 'run-1', finalStatus: 'pass', finishedAt: now.toISOString(), current: true },
  }, 'abc');
  assert.ok(handoff.valid);
  assert.equal(handoff.record.status, 'complete');
  assert.ok(handoff.record.completed.includes('Assistant claimed: Implemented cancel()'));
  assert.ok(handoff.record.validation.includes('Assistant claimed: All tests pass (not verified)'));
  assert.ok(handoff.record.validation.some(line => line === 'Check: Unit tests pass — passed (gate unit-test in run-1)'));
  assert.deepEqual(handoff.record.changedFiles, ['src/order.ts', 'test/order.test.ts']);
  assert.ok(handoff.record.nextSteps.some(line => /should-fix finding in src\/order.ts/.test(line)));
  assert.deepEqual(checkHandoffDocument(handoff.markdown), []);

  // Without a decision or baseline the handoff is partial and says the file list is not task-scoped.
  const open = buildTaskHandoff({
    task: current, review: emptyTaskReview('task-review', now), acceptance: evaluateAcceptance(current, emptyTaskReview('task-review', now), null),
    sessions: [], changedFiles: [], baselineAt: null, run: null,
  }, 'abd');
  assert.ok(open.valid);
  assert.equal(open.record.status, 'partial');
  assert.match(open.record.changedFiles[0] ?? '', /No baseline was recorded/);
  assert.ok(open.record.validation.includes('No quality run is attached to this task.'));
  assert.ok(open.record.blockers.length > 0);
});

test('a review baseline round-trips through the schema', async t => {
  const base = await mkdtemp(join(tmpdir(), 'ax-baseline-schema-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  sh(base, 'init', '-q', '-b', 'main');
  await writeFile(join(base, 'x.ts'), 'x\n');
  const read = await captureWorktree(gitClient(base));
  assert.ok(read.ok);
  const review = ok(setBaseline(emptyTaskReview('task-review', now), read.snapshot, 'session-abc', now));
  assert.equal(review.baseline?.snapshot.head, null);
  assert.ok(validateTaskReview(JSON.parse(JSON.stringify(review))).valid);
  assert.ok(!validateTaskReview({ ...review, extra: 1 }).valid);
});

test('an implementation approval is only valid on a manual session in the Implement phase', async () => {
  const { createSessionRecord } = await import('../index.js');
  const approval = { scope: 'implementation' as const, approvedAt: now.toISOString(), baselineFingerprint: null };
  const base = { id: 'session-a', taskId: 'task-review', projectId: 'demo', template: null, approval };
  assert.ok(createSessionRecord({ ...base, provider: 'manual', phase: 'implement' }, now).valid);
  const client = createSessionRecord({ ...base, provider: 'claude-code', phase: 'implement' }, now);
  assert.ok(!client.valid && client.issues.some(issue => issue.code === 'session.approval_provider'));
  const early = createSessionRecord({ ...base, provider: 'manual', phase: 'plan' }, now);
  assert.ok(!early.valid && early.issues.some(issue => issue.code === 'session.approval_phase'));
  // Sessions recorded before approvals existed stay valid.
  assert.ok(createSessionRecord({ ...base, approval: undefined, provider: 'claude-code', phase: 'plan' }, now).valid);
});
