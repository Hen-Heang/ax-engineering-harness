import { Ajv } from 'ajv';
import sessionSchema from '../../schemas/session.schema.json' with { type: 'json' };
import type { SessionRecord } from '../../config/session.generated.js';
import type { ConfigIssue } from '../../config/validate.js';
import { workflowStateIds } from '../workflow/lifecycle.js';

/**
 * AI session records for a local workbench.
 *
 * Pure and provider-neutral. A session is a conversation with one AI client about one
 * task, made of turns a person started. This module decides what a valid session is
 * and how its turns move; which client answers, and how its output is read, belong to
 * the application that runs the client.
 *
 * Nothing here can mark work as verified. A result is the client's own summary of
 * what it did, kept in the handoff record's shape, and `claimsVerified` is fixed to
 * false by the schema: only a recorded run can verify a claim.
 */

const ajv = new Ajv({ allErrors: true, strict: true });
const checkSession = ajv.compile<SessionRecord>(sessionSchema);

export type SessionTurn = SessionRecord['turns'][number];
export type SessionResult = NonNullable<SessionRecord['result']>;
export type SessionValidation = { valid: true; record: SessionRecord } | { valid: false; issues: ConfigIssue[] };

export const MAX_SESSION_TURNS = 64;
export const MAX_PROMPT_LENGTH = 65536;

function issuesOf(errors: typeof checkSession.errors): ConfigIssue[] {
  return (errors ?? []).map(error => ({
    path: error.instancePath || '/',
    code: `schema.${error.keyword}`,
    message: error.message ?? 'Invalid session field.',
  }));
}

/** Validates a session against its schema and its own invariants. */
export function validateSessionRecord(input: unknown): SessionValidation {
  if (!checkSession(input)) return { valid: false, issues: issuesOf(checkSession.errors) };
  const issues: ConfigIssue[] = [];
  if (!workflowStateIds.includes(input.phase)) {
    issues.push({ path: '/phase', code: 'session.unknown_phase', message: `"${input.phase}" is not a lifecycle state.` });
  }
  input.turns.forEach((turn, index) => {
    if (turn.index !== index + 1) {
      issues.push({ path: `/turns/${index}/index`, code: 'session.turn_order', message: 'Turns are numbered from 1 without gaps.' });
    }
    if (turn.status === 'running' && index !== input.turns.length - 1) {
      issues.push({ path: `/turns/${index}/status`, code: 'session.turn_running', message: 'Only the last turn can still be running.' });
    }
    if ((turn.status === 'running') !== (turn.endedAt === null)) {
      issues.push({ path: `/turns/${index}/endedAt`, code: 'session.turn_end', message: 'A turn has an end time exactly when it is no longer running.' });
    }
  });
  const last = input.turns.at(-1);
  if ((input.status === 'running') !== (last?.status === 'running')) {
    issues.push({ path: '/status', code: 'session.status', message: 'A session is running exactly when its last turn is.' });
  }
  if ((input.provider === 'manual') !== (input.mode === 'manual')) {
    issues.push({ path: '/mode', code: 'session.mode', message: 'Manual sessions, and only they, have the manual mode.' });
  }
  if (input.approval && input.provider !== 'manual') {
    // A client the workbench starts runs read-only. Editing happens in the person's
    // own interactive client, which asks them before each change.
    issues.push({ path: '/approval', code: 'session.approval_provider', message: 'Only a manual session can carry an implementation approval.' });
  }
  if (input.approval && input.phase !== 'implement') {
    issues.push({ path: '/approval', code: 'session.approval_phase', message: 'An implementation session starts in the Implement phase, after the plan was approved.' });
  }
  if (input.updatedAt < input.createdAt) {
    issues.push({ path: '/updatedAt', code: 'session.time_order', message: 'A session cannot be updated before it was created.' });
  }
  return issues.length ? { valid: false, issues } : { valid: true, record: input };
}

export interface NewSessionInput {
  id: string;
  taskId: string;
  projectId: string;
  provider: SessionRecord['provider'];
  phase: string;
  template: SessionRecord['template'];
  /** Only for an implementation session a person approved. */
  approval?: SessionRecord['approval'];
}

function stamp(now: Date, notBefore?: string): string {
  const value = now.toISOString();
  // A clock that moved backwards must not produce a record that fails validation.
  return notBefore !== undefined && value < notBefore ? notBefore : value;
}

/** A session with no turns yet. Its first turn is started separately. */
export function createSessionRecord(input: NewSessionInput, now: Date): SessionValidation {
  const at = stamp(now);
  return validateSessionRecord({
    schemaVersion: 1,
    id: input.id,
    taskId: input.taskId,
    projectId: input.projectId,
    provider: input.provider,
    phase: input.phase,
    mode: input.provider === 'manual' ? 'manual' : 'read-only',
    ...(input.approval ? { approval: input.approval } : {}),
    template: input.template,
    providerSessionId: null,
    status: 'idle',
    turns: [],
    result: null,
    createdAt: at,
    updatedAt: at,
  });
}

export type TurnRefusal = { valid: false; issues: ConfigIssue[] };

function refuse(code: string, message: string): TurnRefusal {
  return { valid: false, issues: [{ path: '/turns', code, message }] };
}

/**
 * Starts the next turn. Refused while another is running, after the session was
 * cancelled, and once the turn limit is reached. A session whose last turn failed
 * may be continued: the person decides whether to try again.
 */
export function startTurn(session: SessionRecord, kind: SessionTurn['kind'], prompt: string, now: Date): SessionValidation {
  if (session.status === 'running') return refuse('session.busy', 'A turn is already running in this session.');
  if (session.status === 'cancelled') return refuse('session.cancelled', 'This session was stopped. Start a new session to continue.');
  if (session.turns.length >= MAX_SESSION_TURNS) return refuse('session.turn_limit', `A session holds at most ${MAX_SESSION_TURNS} turns.`);
  if (session.turns.length > 0 && session.provider !== 'manual' && session.providerSessionId === null) {
    return refuse('session.no_conversation', 'The client never reported a conversation to continue. Start a new session.');
  }
  const at = stamp(now, session.updatedAt);
  return validateSessionRecord({
    ...session,
    status: 'running',
    turns: [...session.turns, {
      index: session.turns.length + 1,
      kind,
      prompt,
      startedAt: at,
      endedAt: null,
      status: 'running',
      exitCode: null,
      error: null,
    }],
    updatedAt: at,
  });
}

export interface TurnEnd {
  status: 'completed' | 'failed' | 'cancelled';
  exitCode: number | null;
  error?: string | null;
  /** Manual sessions: the reply a person pasted back. */
  reply?: string;
  providerSessionId?: string | null;
  result?: SessionResult | null;
}

/**
 * Ends the running turn. A cancelled turn cancels the session; a failed turn leaves
 * it failed but continuable; a completed turn leaves it idle.
 */
export function finishTurn(session: SessionRecord, end: TurnEnd, now: Date): SessionValidation {
  const last = session.turns.at(-1);
  if (session.status !== 'running' || !last || last.status !== 'running') {
    return refuse('session.not_running', 'No turn is running in this session.');
  }
  const at = stamp(now, session.updatedAt);
  const turn: SessionTurn = {
    ...last,
    endedAt: at,
    status: end.status,
    exitCode: end.exitCode,
    error: end.error ? end.error.slice(0, 2000) : null,
    ...(end.reply !== undefined ? { reply: end.reply } : {}),
  };
  return validateSessionRecord({
    ...session,
    status: end.status === 'completed' ? 'idle' : end.status,
    providerSessionId: end.providerSessionId ?? session.providerSessionId,
    turns: [...session.turns.slice(0, -1), turn],
    result: end.result ?? session.result,
    updatedAt: at,
  });
}

/**
 * The shape asked of a client when it summarises a session: the handoff record's
 * fields plus proposed acceptance checks. Plain JSON Schema, so any client that can
 * constrain its output to a schema can be given it.
 */
export const RESULT_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['goal', 'status', 'completed', 'changedFiles', 'decisions', 'blockers', 'failedAttempts', 'nextSteps', 'validation', 'proposedChecks'],
  properties: {
    goal: { type: 'string', description: 'The goal of the work, in one sentence.' },
    status: { enum: ['complete', 'partial', 'blocked', 'abandoned'] },
    completed: { type: 'array', items: { type: 'string' }, description: 'Work actually finished in this session.' },
    changedFiles: { type: 'array', items: { type: 'string' }, description: 'Files changed in this session. Empty when nothing was changed.' },
    decisions: { type: 'array', items: { type: 'string' } },
    blockers: { type: 'array', items: { type: 'string' } },
    failedAttempts: { type: 'array', items: { type: 'string' } },
    nextSteps: { type: 'array', items: { type: 'string' } },
    validation: { type: 'array', items: { type: 'string' }, description: 'What was verified and how, and what was not verified.' },
    proposedChecks: { type: 'array', items: { type: 'string' }, description: 'Observable acceptance checks for the task, at most 16.' },
  },
} as const;

/** The request sent as a result turn. Provider-neutral wording. */
export const RESULT_PROMPT = [
  'Summarise this session as structured output.',
  'Report only what actually happened in this conversation. Do not claim a check ran unless you ran it here.',
  'List files you changed, or none. Propose observable acceptance checks for the task, at most 16.',
  'Keep every list item under 300 characters and on one line.',
].join('\n');

const checkResult = ajv.compile<SessionResult>({ ...sessionSchema.definitions.result, definitions: sessionSchema.definitions });

/** Validates a client's structured summary and fixes it as an unverified result. */
export function parseSessionResult(output: unknown, now: Date): { valid: true; result: SessionResult } | { valid: false; issues: ConfigIssue[] } {
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return { valid: false, issues: [{ path: '/', code: 'result.not_object', message: 'The client did not return a structured result.' }] };
  }
  const candidate = { ...(output as Record<string, unknown>), producedAt: stamp(now), claimsVerified: false };
  if (checkResult(candidate)) return { valid: true, result: candidate };
  return { valid: false, issues: issuesOf(checkResult.errors) };
}

/**
 * What a client said or did, normalized so a page can render any provider the same
 * way. Each provider parses its own output into these; the raw output is kept
 * alongside so nothing is lost when a provider's format changes.
 */
export type SessionEvent =
  | { kind: 'started'; turn: number; providerSessionId: string | null; model: string | null }
  | { kind: 'text-delta'; turn: number; text: string }
  | { kind: 'assistant-text'; turn: number; text: string }
  | { kind: 'tool-use'; turn: number; id: string; name: string; summary: string }
  | { kind: 'tool-result'; turn: number; toolUseId: string; isError: boolean; summary: string }
  | { kind: 'permission-denied'; turn: number; tool: string; summary: string }
  | { kind: 'result'; turn: number; isError: boolean; text: string; durationMs: number | null; costUsd: number | null; structured: unknown }
  | { kind: 'notice'; turn: number; level: 'info' | 'warning' | 'error'; text: string }
  | { kind: 'other'; turn: number; type: string };
