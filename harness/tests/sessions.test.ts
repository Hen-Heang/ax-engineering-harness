import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSessionRecord, finishTurn, MAX_SESSION_TURNS, parseSessionResult, RESULT_OUTPUT_SCHEMA, startTurn,
  validateSessionRecord,
} from '../index.js';
import type { SessionRecord } from '../index.js';

const t0 = new Date('2026-11-30T09:00:00.000Z');
const t1 = new Date('2026-11-30T09:01:00.000Z');
const t2 = new Date('2026-11-30T09:02:00.000Z');

function session(provider: SessionRecord['provider'] = 'claude-code'): SessionRecord {
  const result = createSessionRecord({
    id: 'session-1', taskId: 'task-1', projectId: 'demo', provider, phase: 'investigate',
    template: { id: 'investigate', hash: 'a'.repeat(64), edited: false },
  }, t0);
  assert.ok(result.valid, JSON.stringify(!result.valid && result.issues));
  return result.record;
}

function ok(result: ReturnType<typeof startTurn>): SessionRecord {
  assert.ok(result.valid, JSON.stringify(!result.valid && result.issues));
  return result.record;
}

const validResult = {
  goal: 'Add order cancellation', status: 'partial', completed: ['Read OrderService'], changedFiles: [],
  decisions: ['Refunds out of scope'], blockers: [], failedAttempts: [], nextSteps: ['Implement cancel()'],
  validation: ['Nothing was run'], proposedChecks: ['PENDING orders can be cancelled'],
};

test('a new session is idle, has no turns, and its mode follows its provider', () => {
  const client = session();
  assert.equal(client.status, 'idle');
  assert.equal(client.mode, 'read-only');
  assert.deepEqual(client.turns, []);
  assert.equal(session('manual').mode, 'manual');
});

test('a turn runs, then completes with the client conversation id', () => {
  const running = ok(startTurn(session(), 'message', 'Investigate', t1));
  assert.equal(running.status, 'running');
  assert.equal(running.turns[0]!.index, 1);
  assert.equal(running.turns[0]!.endedAt, null);

  const done = ok(finishTurn(running, { status: 'completed', exitCode: 0, providerSessionId: 'abc12345-0000' }, t2));
  assert.equal(done.status, 'idle');
  assert.equal(done.providerSessionId, 'abc12345-0000');
  assert.equal(done.turns[0]!.status, 'completed');
  assert.equal(done.turns[0]!.endedAt, t2.toISOString());
});

test('a second turn is refused while one runs, and after the session is cancelled', () => {
  const running = ok(startTurn(session(), 'message', 'one', t1));
  assert.equal(startTurn(running, 'message', 'two', t2).valid, false);

  const cancelled = ok(finishTurn(running, { status: 'cancelled', exitCode: null }, t2));
  assert.equal(cancelled.status, 'cancelled');
  const again = startTurn(cancelled, 'message', 'three', t2);
  assert.ok(!again.valid && again.issues[0]!.code === 'session.cancelled');
});

test('a client session cannot continue when the client never reported a conversation', () => {
  const failed = ok(finishTurn(ok(startTurn(session(), 'message', 'one', t1)), { status: 'failed', exitCode: 1, error: 'not logged in' }, t2));
  assert.equal(failed.status, 'failed');
  assert.equal(failed.turns[0]!.error, 'not logged in');
  const again = startTurn(failed, 'message', 'two', t2);
  assert.ok(!again.valid && again.issues[0]!.code === 'session.no_conversation');
});

test('a failed turn with a known conversation may be retried', () => {
  let record = ok(finishTurn(ok(startTurn(session(), 'message', 'one', t1)), { status: 'completed', exitCode: 0, providerSessionId: 'abc12345-0000' }, t1));
  record = ok(finishTurn(ok(startTurn(record, 'message', 'two', t1)), { status: 'failed', exitCode: 1 }, t2));
  assert.equal(ok(startTurn(record, 'message', 'three', t2)).turns.length, 3);
});

test('finishing when nothing runs is refused', () => {
  assert.equal(finishTurn(session(), { status: 'completed', exitCode: 0 }, t1).valid, false);
});

test('the turn limit is enforced', () => {
  let record = session('manual');
  for (let n = 0; n < MAX_SESSION_TURNS; n += 1) {
    record = ok(finishTurn(ok(startTurn(record, 'message', `turn ${n}`, t1)), { status: 'completed', exitCode: null, reply: 'ok' }, t1));
  }
  const over = startTurn(record, 'message', 'one more', t1);
  assert.ok(!over.valid && over.issues[0]!.code === 'session.turn_limit');
});

test('records with inconsistent turns are invalid', () => {
  const running = ok(startTurn(session(), 'message', 'one', t1));
  assert.equal(validateSessionRecord({ ...running, status: 'idle' }).valid, false);
  assert.equal(validateSessionRecord({ ...running, turns: [{ ...running.turns[0]!, index: 2 }] }).valid, false);
  assert.equal(validateSessionRecord({ ...session(), phase: 'ship-it' }).valid, false);
  assert.equal(validateSessionRecord({ ...session(), mode: 'manual' }).valid, false);
  assert.equal(validateSessionRecord({ ...session(), id: '../escape' }).valid, false);
});

test('a structured result is accepted only in the expected shape, and never as verified', () => {
  const parsed = parseSessionResult(validResult, t2);
  assert.ok(parsed.valid);
  assert.equal(parsed.result.claimsVerified, false);
  assert.equal(parsed.result.producedAt, t2.toISOString());

  assert.equal(parseSessionResult({ ...validResult, claimsVerified: true }, t2).valid, true, 'a client claim of verification is overwritten');
  assert.equal(parseSessionResult({ ...validResult, status: 'done' }, t2).valid, false);
  assert.equal(parseSessionResult({ ...validResult, extra: 1 }, t2).valid, false);
  assert.equal(parseSessionResult({ ...validResult, proposedChecks: Array(17).fill('x') }, t2).valid, false);
  assert.equal(parseSessionResult('text', t2).valid, false);
  assert.equal(parseSessionResult(null, t2).valid, false);
});

test('a result attaches to the session through the turn that produced it', () => {
  let record = ok(finishTurn(ok(startTurn(session(), 'message', 'one', t1)), { status: 'completed', exitCode: 0, providerSessionId: 'abc12345-0000' }, t1));
  const parsed = parseSessionResult(validResult, t2);
  assert.ok(parsed.valid);
  record = ok(finishTurn(ok(startTurn(record, 'result', 'summarise', t2)), { status: 'completed', exitCode: 0, result: parsed.result }, t2));
  assert.equal(record.result?.goal, 'Add order cancellation');
  assert.equal(record.turns[1]!.kind, 'result');
});

test('the output schema asks for exactly the result fields a client can supply', () => {
  assert.deepEqual(
    [...RESULT_OUTPUT_SCHEMA.required].sort(),
    Object.keys(validResult).sort(),
  );
});
