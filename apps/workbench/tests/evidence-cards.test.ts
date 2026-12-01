import assert from 'node:assert/strict';
import test from 'node:test';
import type { SessionRecord } from '@ax-harness/core';
import { CARD_LIMIT, evidenceCards, type EvidenceCard, type EvidenceInput } from '../lib/evidence-cards';

const at = (minute: number) => `2026-12-02T10:${String(minute).padStart(2, '0')}:00.000Z`;

type SessionFacts = EvidenceInput['sessions'][number];
const result = (extra: Partial<NonNullable<SessionRecord['result']>> = {}): NonNullable<SessionRecord['result']> => ({
  goal: 'Cancel orders', status: 'complete', completed: [], changedFiles: [], decisions: [], blockers: [], failedAttempts: [], nextSteps: [],
  validation: [], proposedChecks: [], producedAt: at(4), claimsVerified: false, ...extra,
});

function input(extra: Partial<EvidenceInput> = {}): EvidenceInput {
  return {
    projectName: 'Orders',
    changes: { branch: 'feature/cancel', head: '0123456789abcdef', files: [], truncated: false, baselineAt: null },
    run: { state: 'none' },
    acceptance: { checks: [], blockers: ['Add at least one acceptance check.'] },
    findings: [],
    sessions: [],
    blockersShownElsewhere: false,
    handoffReady: false,
    ...extra,
  };
}

const card = <K extends EvidenceCard['kind']>(cards: EvidenceCard[], kind: K) => cards.find(item => item.kind === kind) as Extract<EvidenceCard, { kind: K }> | undefined;

test('a task with no record of any work shows no evidence at all', () => {
  assert.deepEqual(evidenceCards(input()), []);
  assert.deepEqual(evidenceCards(input({ acceptance: { checks: [{ text: 'Tests pass', source: 'recorded', stage: null, verdict: 'unrun' }], blockers: [] } })), []);
});

test('changed files are observed from Git, with their source and a bounded list', () => {
  const files = Array.from({ length: 11 }, (_, index) => ({ path: `src/f${index}.ts`, kind: index === 0 ? 'added' as const : 'modified' as const }));
  const changes = card(evidenceCards(input({ changes: { branch: 'feature/cancel', head: '0123456789abcdef', files, truncated: false, baselineAt: at(1) } })), 'changes');
  assert.equal(changes?.origin, 'observed');
  assert.equal(changes?.state, 'changed');
  assert.equal(changes?.count, 11);
  assert.deepEqual(changes?.byKind, { added: 1, modified: 10 });
  assert.equal(changes?.files.length, CARD_LIMIT.files);
  assert.equal(changes?.more, 3);
  assert.match(changes!.source, /Git status of Orders, branch feature\/cancel at 0123456789ab, compared with the baseline/);
  assert.equal(changes?.at, at(1));
});

test('unreadable Git says so rather than looking clean', () => {
  const cards = evidenceCards(input({ changes: null, run: { state: 'unavailable' } }));
  assert.equal(card(cards, 'changes')?.state, 'unreadable');
  const run = card(cards, 'quality-run');
  assert.equal(run?.state, 'unreadable');
  assert.deepEqual(run?.gates, []);
});

test('without a run every gate is unrun, and a recorded run reports each outcome as recorded', () => {
  const files = [{ path: 'a.ts', kind: 'modified' as const }];
  const none = card(evidenceCards(input({ changes: { branch: null, head: null, files, truncated: false, baselineAt: null } })), 'quality-run');
  assert.equal(none?.state, 'none');
  assert.equal(none?.finalStatus, null);

  const gates = [
    { stage: 'build', title: 'Build', outcome: 'passed' as const, reason: null },
    { stage: 'unit', title: 'Unit tests', outcome: 'failed' as const, reason: null },
    { stage: 'integration', title: 'Integration tests', outcome: 'unavailable' as const, reason: 'No command declared' },
    { stage: 'security', title: 'Security', outcome: 'unrun' as const, reason: null },
  ];
  const run = (current: boolean) => card(evidenceCards(input({
    run: { state: 'attached', id: 'qr-1', finalStatus: 'fail', finishedAt: at(3), current, startedInWorkbench: false, gates },
  })), 'quality-run');
  assert.equal(run(true)?.state, 'current');
  assert.deepEqual(run(true)?.gates.map(gate => gate.outcome), ['passed', 'failed', 'unavailable', 'unrun']);
  assert.match(run(true)!.source, /Quality run qr-1 · attached from AX CLI/);
  assert.equal(run(false)?.state, 'stale');
});

test('the checklist keeps observed verdicts apart from checks a person marked', () => {
  const checklist = card(evidenceCards(input({
    run: { state: 'attached', id: 'qr-2', finalStatus: 'pass', finishedAt: at(3), current: true, startedInWorkbench: true, gates: [] },
    acceptance: {
      checks: [
        { text: 'Unit tests pass', source: 'evidence', stage: 'unit', verdict: 'passed' },
        { text: 'Docs updated', source: 'recorded', stage: null, verdict: 'passed' },
      ],
      blockers: [],
    },
  })), 'checklist');
  assert.deepEqual(checklist?.checks.map(check => [check.origin, check.verdict]), [['observed', 'passed'], ['human', 'passed']]);
  assert.equal(checklist?.checks[1]?.basis, 'recorded by you, no run evidence');
  assert.equal(checklist?.origin, 'human', 'a list with any hand-marked check is not presented as wholly observed');
});

test('blockers appear on the checklist only when no decision card lists them', () => {
  const base = {
    run: { state: 'unavailable' as const },
    acceptance: { checks: [{ text: 'Tests pass', source: 'evidence' as const, stage: 'unit', verdict: 'unrun' as const }], blockers: ['1 acceptance check has not passed.'] },
  };
  assert.deepEqual(card(evidenceCards(input(base)), 'checklist')?.blockers, ['1 acceptance check has not passed.']);
  assert.deepEqual(card(evidenceCards(input({ ...base, blockersShownElsewhere: true })), 'checklist')?.blockers, []);
});

test('findings are the person’s, open ones first by severity', () => {
  const findings = card(evidenceCards(input({
    findings: [
      { severity: 'note', text: 'Naming', path: null, line: null, status: 'open' },
      { severity: 'blocking', text: 'Refund missing', path: 'src/Order.java', line: 42, status: 'open' },
      { severity: 'should-fix', text: 'Old', path: null, line: null, status: 'resolved' },
    ],
  })), 'findings');
  assert.equal(findings?.origin, 'human');
  assert.equal(findings?.open, 2);
  assert.equal(findings?.blocking, 1);
  assert.equal(findings?.resolved, 1);
  assert.deepEqual(findings?.items.map(item => item.where), ['src/Order.java:42', null]);
});

test('the assistant’s result stays a claim, compared with Git but never made a result', () => {
  const sessions: SessionFacts[] = [
    { id: 's-old', provider: 'manual', updatedAt: at(1), result: result({ changedFiles: ['old.ts'] }) },
    { id: 's-new', provider: 'claude-code', updatedAt: at(5), result: result({ changedFiles: ['a.ts', 'ghost.ts'], validation: ['All tests pass'], blockers: ['None'] }) },
    { id: 's-none', provider: 'manual', updatedAt: at(9), result: null },
  ];
  const cards = evidenceCards(input({ sessions, changes: { branch: null, head: null, files: [{ path: 'a.ts', kind: 'modified' }], truncated: false, baselineAt: null } }));
  const claims = card(cards, 'claims');
  assert.equal(claims?.origin, 'assistant');
  assert.equal(claims?.sessionId, 's-new');
  assert.deepEqual(claims?.changedFiles, ['a.ts', 'ghost.ts']);
  assert.equal(claims?.notInGit, 1);
  assert.deepEqual(claims?.validation, ['All tests pass']);
  // A claimed passing test run does not create a run or a passed gate.
  assert.equal(card(cards, 'quality-run')?.state, 'none');
  assert.equal(card(evidenceCards(input({ sessions, changes: null })), 'claims')?.notInGit, null);
});

test('the handoff card appears only once there is a handoff to read', () => {
  const sessions: SessionFacts[] = [{ id: 's', provider: 'manual', updatedAt: at(1), result: result() }];
  assert.equal(card(evidenceCards(input({ sessions })), 'handoff'), undefined);
  assert.equal(card(evidenceCards(input({ sessions, handoffReady: true })), 'handoff')?.origin, 'observed');
});
