import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  aggregateCi, authorize, buildRunRecord, executeDeployment, executePullRequest, githubHost, gitClient,
  normalizeCheck, persistRunRecord, planDeployment, planPullRequest, readCiStatus, validateDeliveryRecord,
  type CodeHost, type DeploymentAdapter, type DeploymentTarget, type HumanApproval, type ProgramRunner,
  type ProjectConfig, type PullRequestDraft, type RawCheck,
} from '../index.js';

/**
 * Pull requests, CI and deployment against fakes.
 *
 * Git state comes from real temporary repositories. The code host and deployment
 * provider are fakes that record what they were asked, so nothing here contacts
 * GitHub, creates a pull request, or starts a deployment.
 */

const SLUG = 'example-owner/example-repo';

function project(overrides: { github?: boolean; targets?: DeploymentTarget[] } = {}): ProjectConfig {
  return {
    schemaVersion: 1,
    project: { name: 'delivery-fixture', mode: 'single-repo', profile: 'harness-tooling' },
    context: {},
    commands: {},
    tools: {
      codebase: { enabled: true }, docs: { enabled: true },
      github: { enabled: overrides.github ?? true }, database: { enabled: false, mode: 'metadata-only' },
    },
    permissions: { direct_main_push: false, force_push: false, production_deploy: false, database_write: false, secrets_access: false },
    quality: { build: false, lint: false, typecheck: false, tests: false, integration_tests: false, security: false, review: true, eval: false, human_approval: true },
    limits: { max_retries: 1, max_duration_seconds: 60 },
    ...(overrides.targets ? { delivery: { deployment: { targets: overrides.targets as [DeploymentTarget] } } } : {}),
  };
}

function sh(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

/**
 * A repository whose push URL names github.com, so a slug can be read, while fetch
 * and ls-remote use a local bare repository. Nothing is ever pushed to the push URL:
 * the test pushes to the bare path explicitly.
 */
async function repository(t: { after(fn: () => unknown): void }) {
  const base = await mkdtemp(join(tmpdir(), 'ax-delivery-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'app');
  const bare = join(base, 'remote.git');
  await mkdir(root);
  sh(base, 'init', '-q', '--bare', bare);
  sh(root, 'init', '-q', '-b', 'main');
  sh(root, 'config', 'user.name', 'AX Test');
  sh(root, 'config', 'user.email', 'ax@example.invalid');
  sh(root, 'config', 'commit.gpgsign', 'false');
  await writeFile(join(root, '.gitignore'), '.ax/runs/\n');
  await writeFile(join(root, 'app.js'), 'export const a = 1;\n');
  sh(root, 'add', '.gitignore', 'app.js');
  sh(root, 'commit', '-q', '-m', 'chore: initial');
  sh(root, 'remote', 'add', 'origin', bare);
  sh(root, 'config', 'remote.origin.pushurl', `https://github.com/${SLUG}.git`);
  sh(root, 'push', '-q', bare, 'main');
  sh(root, 'switch', '-q', '-c', 'feat/thing');
  await writeFile(join(root, 'app.js'), 'export const a = 2;\n');
  sh(root, 'commit', '-q', '-am', 'feat: thing');
  sh(root, 'push', '-q', bare, 'feat/thing');
  return { root, bare, head: sh(root, 'rev-parse', 'HEAD') };
}

async function recordQuality(root: string, commit: string, finalStatus: 'pass' | 'fail', clean = true) {
  const now = new Date().toISOString();
  const record = buildRunRecord({
    project: 'delivery-fixture',
    profile: 'harness-tooling',
    actor: { kind: 'human-cli' },
    execution: {
      startedAt: now, finishedAt: now, durationMs: 0, executed: true, denied: false,
      authorization: authorize({ actor: { kind: 'human-cli' }, capability: 'run_tests', project: project() }),
      gates: [{ stage: 'build', title: 'Build', outcome: finalStatus === 'pass' ? 'passed' : 'failed', command: 'npm run build', reason: null }],
      finalStatus,
    },
    repository: { commit, branch: 'feat/thing', clean },
  });
  assert.ok(record.valid);
  if (record.valid) await persistRunRecord(root, record.record);
}

interface FakeHost extends CodeHost {
  created: PullRequestDraft[];
}

function fakeHost(options: { checks?: RawCheck[] | 'fail'; open?: number[]; defaultBranch?: string } = {}): FakeHost {
  const created: PullRequestDraft[] = [];
  return {
    id: 'fake',
    created,
    authentication: async () => 'available',
    repository: async slug => ({ ok: true, value: { slug, defaultBranch: options.defaultBranch ?? 'main' } }),
    openPullRequests: async (_slug, head) => ({
      ok: true,
      value: (options.open ?? []).map(number => ({ number, url: `https://github.com/${SLUG}/pull/${number}`, head, base: 'main', state: 'open' as const })),
    }),
    createPullRequest: async (_slug, draft) => {
      created.push(draft);
      return { ok: true, value: { number: 42, url: `https://github.com/${SLUG}/pull/42`, head: draft.head, base: draft.base, state: 'open' } };
    },
    checks: async () => options.checks === 'fail'
      ? { ok: false, failure: 'unauthenticated' }
      : { ok: true, value: options.checks ?? [] },
  };
}

const PASSING: RawCheck[] = [{ name: 'build', source: 'check-run', status: 'completed', conclusion: 'success' }];

function approve(capability: string, binding: string): HumanApproval {
  return { capability, grantedBy: 'repository owner', grantedAt: new Date().toISOString(), binding };
}

// --- Pull requests -----------------------------------------------------------------

test('a pull request plan reads the repository, finds the pushed commit, and requires approval', async t => {
  const { root, head } = await repository(t);
  await recordQuality(root, head, 'pass');
  const host = fakeHost();
  const plan = await planPullRequest(gitClient(root), host, {
    root, project: project(), actor: { kind: 'human-cli' }, title: 'feat: thing', body: 'Why and what.',
  });
  assert.equal(plan.ready, true, JSON.stringify(plan.blockers));
  assert.equal(plan.slug, SLUG);
  assert.equal(plan.head, 'feat/thing');
  assert.equal(plan.base, 'main');
  assert.equal(plan.commit, head);
  assert.equal(plan.pushed, true);
  assert.equal(plan.quality?.status, 'passed');
  assert.equal(plan.authorization?.outcome, 'requires-approval');
  assert.equal(plan.executable, false);
  assert.equal(host.created.length, 0, 'planning creates nothing');
});

test('a pull request is created only with an approval bound to that exact plan', async t => {
  const { root } = await repository(t);
  const host = fakeHost();
  const base = { root, project: project(), actor: { kind: 'human-cli' } as const, title: 'feat: thing', body: '' };
  const plan = await planPullRequest(gitClient(root), host, base);
  const digest = plan.digest as string;

  // No approval.
  const unapproved = await executePullRequest(gitClient(root), host, base, digest);
  assert.equal(unapproved.outcome, 'refused');
  assert.equal(unapproved.code, 'approval-required');

  // An approval for another plan.
  const wrong = await executePullRequest(gitClient(root), host, { ...base, approval: approve('create_pull_request', 'ffffffffffffffff') }, digest);
  assert.equal(wrong.code, 'approval-required');

  // An approval for another capability.
  const other = await executePullRequest(gitClient(root), host, { ...base, approval: approve('comment_issue_or_pr', digest) }, digest);
  assert.equal(other.code, 'approval-required');
  assert.equal(host.created.length, 0);

  const created = await executePullRequest(gitClient(root), host, { ...base, approval: approve('create_pull_request', digest) }, digest);
  assert.equal(created.outcome, 'succeeded');
  assert.equal(created.pullRequest?.number, 42);
  assert.deepEqual(host.created, [{ head: 'feat/thing', base: 'main', title: 'feat: thing', body: '' }]);
});

test('an approval does not carry over to another base, title, commit, or repository', async t => {
  const { root, bare } = await repository(t);
  const host = fakeHost();
  const base = { root, project: project(), actor: { kind: 'human-cli' } as const, title: 'feat: thing', body: '' };
  const digest = (await planPullRequest(gitClient(root), host, base)).digest as string;
  const approval = approve('create_pull_request', digest);

  const otherBase = await planPullRequest(gitClient(root), host, { ...base, base: 'develop', approval });
  assert.notEqual(otherBase.digest, digest);
  assert.equal(otherBase.authorization?.outcome, 'requires-approval');

  const otherTitle = await planPullRequest(gitClient(root), host, { ...base, title: 'feat: something else', approval });
  assert.equal(otherTitle.authorization?.outcome, 'requires-approval');

  // A new commit on the same branch is a different pull request.
  await writeFile(join(root, 'app.js'), 'export const a = 3;\n');
  sh(root, 'commit', '-q', '-am', 'feat: more');
  sh(root, 'push', '-q', bare, 'feat/thing');
  const moved = await executePullRequest(gitClient(root), host, { ...base, approval }, digest);
  assert.equal(moved.outcome, 'refused');
  assert.equal(moved.code, 'plan-changed');

  // Another repository, same branch and commit.
  sh(root, 'config', 'remote.origin.pushurl', 'https://github.com/someone-else/repo.git');
  const elsewhere = await planPullRequest(gitClient(root), host, { ...base, approval });
  assert.equal(elsewhere.slug, 'someone-else/repo');
  assert.equal(elsewhere.authorization?.outcome, 'requires-approval');
  assert.equal(host.created.length, 0);
});

test('an unpushed branch, the default branch, an existing PR, and a failed quality run all block', async t => {
  const { root, head } = await repository(t);
  const actor = { kind: 'human-cli' } as const;
  const ask = { root, project: project(), actor, title: 't', body: '' };

  const existing = await planPullRequest(gitClient(root), fakeHost({ open: [7] }), ask);
  assert.ok(existing.blockers.some(blocker => blocker.code === 'pull-request-exists'));

  const fromDefault = await planPullRequest(gitClient(root), fakeHost(), { ...ask, head: 'main', base: 'release' });
  assert.ok(fromDefault.blockers.some(blocker => blocker.code === 'head-is-default'));

  const same = await planPullRequest(gitClient(root), fakeHost(), { ...ask, base: 'feat/thing' });
  assert.ok(same.blockers.some(blocker => blocker.code === 'same-branch'));

  await recordQuality(root, head, 'fail');
  const failed = await planPullRequest(gitClient(root), fakeHost(), ask);
  assert.ok(failed.blockers.some(blocker => blocker.code === 'quality-failed'));

  await writeFile(join(root, 'app.js'), 'export const a = 4;\n');
  sh(root, 'commit', '-q', '-am', 'feat: unpushed');
  const stale = await planPullRequest(gitClient(root), fakeHost(), ask);
  assert.ok(stale.blockers.some(blocker => blocker.code === 'push-stale'));
});

test('the GitHub tool switched off denies pull request creation outright', async t => {
  const { root } = await repository(t);
  const plan = await planPullRequest(gitClient(root), fakeHost(), {
    root, project: project({ github: false }), actor: { kind: 'human-cli' }, title: 't', body: '',
  });
  assert.equal(plan.authorization?.outcome, 'denied');
  assert.equal(plan.ready, false);
});

// --- CI ---------------------------------------------------------------------------

test('CI states are normalised without ever turning pending or absent into passed', () => {
  const run = (status: string, conclusion: string | null): RawCheck => ({ name: 'x', source: 'check-run', status, conclusion });
  assert.equal(normalizeCheck(run('completed', 'success')).state, 'passed');
  assert.equal(normalizeCheck(run('completed', 'failure')).state, 'failed');
  assert.equal(normalizeCheck(run('completed', 'timed_out')).state, 'failed');
  assert.equal(normalizeCheck(run('completed', 'cancelled')).state, 'cancelled');
  assert.equal(normalizeCheck(run('in_progress', null)).state, 'pending');
  assert.equal(normalizeCheck(run('queued', null)).state, 'pending');
  assert.equal(normalizeCheck(run('completed', 'something-new')).state, 'unknown');
  assert.equal(normalizeCheck(run('completed', 'skipped')).informational, true);
  assert.equal(normalizeCheck({ name: 's', source: 'status', status: 'pending', conclusion: null }).state, 'pending');
  assert.equal(normalizeCheck({ name: 's', source: 'status', status: 'error', conclusion: null }).state, 'failed');

  assert.equal(aggregateCi([]).overall, 'unavailable');
  assert.equal(aggregateCi([normalizeCheck(run('completed', 'skipped'))]).overall, 'unavailable');
  assert.equal(aggregateCi([normalizeCheck(run('completed', 'success')), normalizeCheck(run('in_progress', null))]).overall, 'pending');
  assert.equal(aggregateCi([normalizeCheck(run('completed', 'success')), normalizeCheck(run('completed', 'failure'))]).overall, 'failed');
  assert.equal(aggregateCi([normalizeCheck(run('completed', 'success')), normalizeCheck(run('completed', 'skipped'))]).overall, 'passed');
});

test('reading CI reports success, failure, pending, and unavailable as themselves', async () => {
  const request = { project: project(), actor: { kind: 'human-cli' } as const, slug: SLUG, commit: 'a'.repeat(40) };
  assert.equal((await readCiStatus(fakeHost({ checks: PASSING }), request)).overall, 'passed');
  assert.equal((await readCiStatus(fakeHost({ checks: [{ name: 'b', source: 'check-run', status: 'completed', conclusion: 'failure' }] }), request)).overall, 'failed');
  assert.equal((await readCiStatus(fakeHost({ checks: [{ name: 'b', source: 'check-run', status: 'queued', conclusion: null }] }), request)).overall, 'pending');
  const unreadable = await readCiStatus(fakeHost({ checks: 'fail' }), request);
  assert.equal(unreadable.overall, 'unavailable');
  assert.equal(unreadable.reason, 'unauthenticated');
  const none = await readCiStatus(fakeHost({ checks: [] }), request);
  assert.equal(none.overall, 'unavailable');
  assert.equal(none.reason, 'no-checks');
  const off = await readCiStatus(fakeHost({ checks: PASSING }), { ...request, project: project({ github: false }) });
  assert.equal(off.overall, 'unavailable');
  assert.equal(off.reason, 'capability');
});

// --- The GitHub adapter, through a fake transport -------------------------------------

function transport(responses: Record<string, { status?: 'succeeded' | 'failed' | 'unavailable'; stdout?: string; stderr?: string }>) {
  const calls: string[][] = [];
  const runner: ProgramRunner = async (program, args) => {
    assert.equal(program, 'gh');
    calls.push([...args]);
    const key = Object.keys(responses).find(prefix => args.join(' ').startsWith(prefix));
    const response = key === undefined ? { status: 'failed' as const, stderr: 'HTTP 404' } : responses[key];
    return {
      status: response?.status ?? 'succeeded', exitCode: response?.status === 'failed' ? 1 : 0,
      stdout: response?.stdout ?? '', stderr: response?.stderr ?? '', outputTruncated: false,
    };
  };
  return { calls, runner };
}

test('the GitHub adapter reads metadata and normalises a created pull request', async () => {
  const { calls, runner } = transport({
    [`api --method GET repos/${SLUG}`]: { stdout: JSON.stringify({ full_name: SLUG, default_branch: 'develop' }) },
    [`api --method POST repos/${SLUG}/pulls`]: {
      stdout: JSON.stringify({ number: 9, html_url: `https://github.com/${SLUG}/pull/9`, state: 'open', merged_at: null, head: { ref: 'feat/x' }, base: { ref: 'develop' } }),
    },
  });
  const host = githubHost({ cwd: tmpdir(), runner });
  const meta = await host.repository(SLUG);
  assert.deepEqual(meta, { ok: true, value: { slug: SLUG, defaultBranch: 'develop' } });
  const created = await host.createPullRequest(SLUG, { head: 'feat/x', base: 'develop', title: '@/etc/passwd', body: 'b' });
  assert.deepEqual(created, { ok: true, value: { number: 9, url: `https://github.com/${SLUG}/pull/9`, head: 'feat/x', base: 'develop', state: 'open' } });
  // A title that looks like a file reference is sent as a raw -f field, never -F.
  const post = calls.find(args => args.includes('POST')) ?? [];
  assert.ok(post.includes('title=@/etc/passwd'));
  assert.equal(post.includes('-F'), false);
  assert.equal(calls.some(args => args.includes('merge')), false);
});

test('the GitHub adapter reports authentication as a yes or no and never passes its output on', async () => {
  const { runner } = transport({ 'auth status': { status: 'failed', stderr: 'Logged in as someone, token: gho_secretvalue' } });
  assert.equal(await githubHost({ cwd: tmpdir(), runner }).authentication(), 'unavailable');
  const missing = transport({ 'auth status': { status: 'unavailable' } });
  assert.equal(await githubHost({ cwd: tmpdir(), runner: missing.runner }).authentication(), 'tool-missing');
});

test('the GitHub adapter treats a partial page of checks as unreadable, not as a result', async () => {
  const sha = 'b'.repeat(40);
  const { runner } = transport({
    [`api --method GET repos/${SLUG}/commits/${sha}/check-runs`]: { stdout: JSON.stringify({ total_count: 150, check_runs: [{ name: 'a', status: 'completed', conclusion: 'success' }] }) },
    [`api --method GET repos/${SLUG}/commits/${sha}/status`]: { stdout: JSON.stringify({ statuses: [] }) },
  });
  const result = await githubHost({ cwd: tmpdir(), runner }).checks(SLUG, sha);
  assert.deepEqual(result, { ok: false, failure: 'truncated' });
});

// --- Deployment ---------------------------------------------------------------------

function fakeAdapter(outcome: 'dispatched' | 'failed' = 'dispatched'): DeploymentAdapter & { executed: number } {
  const adapter = {
    provider: 'fake',
    executed: 0,
    detect: async () => ({ found: true, evidence: ['fake.json'] }),
    plan: async () => ({ steps: ['fake deploy'], blockers: [], requiresPushedBranch: true }),
    execute: async () => {
      adapter.executed += 1;
      return { outcome, code: outcome === 'failed' ? 'provider-said-no' : null, reference: 'fake-run' };
    },
  };
  return adapter;
}

const TARGETS: DeploymentTarget[] = [
  { id: 'web-preview', environment: 'preview', provider: 'fake' },
  { id: 'api-staging', environment: 'staging', provider: 'fake' },
  { id: 'production', environment: 'production', provider: 'fake' },
  { id: 'railway-staging', environment: 'staging', provider: 'railway' },
];

test('a preview deployment of a clean, pushed, verified commit is allowed and dispatched', async t => {
  const { root, head } = await repository(t);
  await recordQuality(root, head, 'pass');
  const adapter = fakeAdapter();
  const deps = { git: gitClient(root), adapters: [adapter], host: fakeHost({ checks: PASSING }) };
  const ask = { root, project: project({ targets: TARGETS }), actor: { kind: 'human-cli' } as const, target: 'web-preview' };
  const plan = await planDeployment(ask, deps);
  assert.equal(plan.decision, 'allowed', JSON.stringify(plan.blockers));
  assert.equal(plan.commit, head);
  assert.equal(adapter.executed, 0, 'planning deploys nothing');
  const result = await executeDeployment(ask, deps, plan.digest as string);
  assert.equal(result.outcome, 'dispatched');
  assert.equal(adapter.executed, 1);
});

test('staging requires an approval bound to the plan, and CI that passed', async t => {
  const { root, head } = await repository(t);
  await recordQuality(root, head, 'pass');
  const adapter = fakeAdapter();
  const ask = { root, project: project({ targets: TARGETS }), actor: { kind: 'human-cli' } as const, target: 'api-staging' };

  const pending = await planDeployment(ask, { git: gitClient(root), adapters: [adapter], host: fakeHost({ checks: [{ name: 'b', source: 'check-run', status: 'queued', conclusion: null }] }) });
  assert.equal(pending.decision, 'blocked');
  assert.ok(pending.blockers.some(blocker => blocker.code === 'ci-not-passed'));

  const deps = { git: gitClient(root), adapters: [adapter], host: fakeHost({ checks: PASSING }) };
  const plan = await planDeployment(ask, deps);
  assert.equal(plan.decision, 'requires-approval');
  const refused = await executeDeployment(ask, deps, plan.digest as string);
  assert.equal(refused.code, 'approval-required');
  assert.equal(adapter.executed, 0);

  const approved = await executeDeployment({ ...ask, approval: approve('staging_deploy', plan.digest as string) }, deps, plan.digest as string);
  assert.equal(approved.outcome, 'dispatched');
});

test('production is denied before any adapter is consulted, whatever the approval says', async t => {
  const { root, head } = await repository(t);
  await recordQuality(root, head, 'pass');
  const adapter = fakeAdapter();
  const deps = { git: gitClient(root), adapters: [adapter], host: fakeHost({ checks: PASSING }) };
  const ask = {
    root, project: project({ targets: TARGETS }), actor: { kind: 'human-cli' } as const, target: 'production',
    approval: approve('production_deploy', '0123456789abcdef'),
  };
  const plan = await planDeployment(ask, deps);
  assert.equal(plan.decision, 'denied');
  assert.match(plan.denial ?? '', /Production deployment is denied/);
  const result = await executeDeployment(ask, deps, '0123456789abcdef');
  assert.equal(result.outcome, 'refused');
  assert.equal(adapter.executed, 0);
  for (const agent of ['backend-engineer', 'frontend-engineer']) {
    assert.equal(authorize({ actor: { kind: 'agent', role: agent }, capability: 'production_deploy', project: project() }).outcome, 'denied');
  }
});

test('an unknown target or a provider with no adapter is denied', async t => {
  const { root } = await repository(t);
  const deps = { git: gitClient(root), adapters: [fakeAdapter()] };
  const base = { root, project: project({ targets: TARGETS }), actor: { kind: 'human-cli' } as const };
  assert.equal((await planDeployment({ ...base, target: 'nowhere' }, deps)).decision, 'denied');
  assert.equal((await planDeployment({ ...base, target: 'Bad Target' }, deps)).decision, 'denied');
  const railway = await planDeployment({ ...base, target: 'railway-staging' }, deps);
  assert.equal(railway.decision, 'denied');
  assert.match(railway.denial ?? '', /no AX adapter/);
});

test('failed verification, a dirty tree, an unpushed commit, or a mismatched commit blocks deployment', async t => {
  const { root, head } = await repository(t);
  const adapter = fakeAdapter();
  const deps = { git: gitClient(root), adapters: [adapter], host: fakeHost({ checks: PASSING }) };
  const ask = { root, project: project({ targets: TARGETS }), actor: { kind: 'human-cli' } as const, target: 'web-preview' };
  const codes = async (extra = {}) => (await planDeployment({ ...ask, ...extra }, deps)).blockers.map(blocker => blocker.code);

  assert.ok((await codes()).includes('quality-not-passed'), 'no quality run recorded');
  await recordQuality(root, head, 'fail');
  assert.ok((await codes()).includes('quality-not-passed'), 'a failed run');
  await recordQuality(root, head, 'pass', false);
  assert.ok((await codes()).includes('quality-not-passed'), 'a run over a dirty tree');
  await recordQuality(root, head, 'pass');
  assert.deepEqual(await codes(), []);

  assert.ok((await codes({ commit: 'c'.repeat(40) })).includes('commit-mismatch'));

  await writeFile(join(root, 'app.js'), 'export const a = "dirty";\n');
  assert.ok((await codes()).includes('dirty-tree'));
  sh(root, 'commit', '-q', '-am', 'feat: local only');
  const local = await codes();
  assert.ok(local.includes('not-pushed'));
  assert.equal(adapter.executed, 0);
});

test('a plan whose commit changed since approval is refused, and a provider failure is reported as one', async t => {
  const { root, head, bare } = await repository(t);
  await recordQuality(root, head, 'pass');
  const failing = fakeAdapter('failed');
  const deps = { git: gitClient(root), adapters: [failing], host: fakeHost({ checks: PASSING }) };
  const ask = { root, project: project({ targets: TARGETS }), actor: { kind: 'human-cli' } as const, target: 'web-preview' };
  const plan = await planDeployment(ask, deps);
  const failed = await executeDeployment(ask, deps, plan.digest as string);
  assert.equal(failed.outcome, 'failed');
  assert.equal(failed.code, 'provider-said-no');

  await writeFile(join(root, 'app.js'), 'export const a = 5;\n');
  sh(root, 'commit', '-q', '-am', 'feat: newer');
  sh(root, 'push', '-q', bare, 'feat/thing');
  const moved = await executeDeployment(ask, deps, plan.digest as string);
  assert.equal(moved.outcome, 'refused');
  assert.equal(failing.executed, 1, 'the changed plan never reached the provider');
});

test('a delivery record has nowhere to put a secret', () => {
  const base = {
    schemaVersion: 1, id: `delivery-${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}`, kind: 'delivery', operation: 'deploy',
    project: 'fixture', actor: { kind: 'human-cli' }, startedAt: '2026-09-23T00:00:00.000Z', finishedAt: '2026-09-23T00:00:01.000Z',
    outcome: 'dispatched', steps: [], notes: ['ok'],
  };
  assert.equal(validateDeliveryRecord(base).valid, true);
  assert.equal(validateDeliveryRecord({ ...base, token: 'ghp_x' }).valid, false);
  assert.equal(validateDeliveryRecord({ ...base, environment: { TOKEN: 'x' } }).valid, false);
  assert.equal(validateDeliveryRecord({ ...base, repository: { url: 'https://user:tok@github.com/a/b' } }).valid, false);
  assert.equal(validateDeliveryRecord({ ...base, files: ['/home/user/.ssh/id_rsa'] }).valid, false);
  assert.equal(validateDeliveryRecord({ ...base, outcome: 'deployed' }).valid, false, 'no outcome claims a finished deployment');
});

test('the GitHub adapter treats a partial page of commit statuses as unreadable', async () => {
  const sha = 'c'.repeat(40);
  const { runner } = transport({
    [`api --method GET repos/${SLUG}/commits/${sha}/check-runs`]: { stdout: JSON.stringify({ total_count: 0, check_runs: [] }) },
    [`api --method GET repos/${SLUG}/commits/${sha}/status`]: {
      stdout: JSON.stringify({ total_count: 140, statuses: [{ context: 'ci/a', state: 'success' }] }),
    },
  });
  assert.deepEqual(await githubHost({ cwd: tmpdir(), runner }).checks(SLUG, sha), { ok: false, failure: 'truncated' });
});
