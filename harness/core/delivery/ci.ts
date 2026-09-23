import { authorize, type Actor, type AuthorizationDecision } from '../permissions/authorize.js';
import { checkSha, checkSlug } from './validate.js';
import type { CodeHost, HostFailure, RawCheck } from './hosts.js';
import type { ProjectConfig } from '../../config/project.generated.js';

/**
 * Continuous integration results for one exact commit, normalised.
 *
 * Six states, and they are not interchangeable. Pending is not passed; no checks at
 * all is `unavailable`, never passed; a check this module does not recognise is
 * `unknown`. A skipped or neutral check reports nothing about the code, so it is
 * listed but carries no weight, and a commit whose only checks were skipped has no
 * CI signal at all.
 */

export type CiState = 'passed' | 'failed' | 'pending' | 'cancelled' | 'unavailable' | 'unknown';

export const CI_STATES: readonly CiState[] = ['passed', 'failed', 'pending', 'cancelled', 'unavailable', 'unknown'];

export interface CiCheckResult {
  name: string;
  source: RawCheck['source'];
  state: CiState;
  /** Excluded from the overall result because it carries no signal. */
  informational: boolean;
  /** What the host said, for a person to check the mapping. */
  reported: string;
}

export interface CiStatus {
  overall: CiState;
  commit: string;
  checks: CiCheckResult[];
  /** Why the overall result is unavailable, when it is. */
  reason: HostFailure | 'no-checks' | 'only-informational' | 'capability' | 'invalid-request' | null;
  authorization: AuthorizationDecision | null;
}

const PENDING = new Set(['queued', 'in_progress', 'waiting', 'requested', 'pending', 'expected']);
const FAILED = new Set(['failure', 'timed_out', 'action_required', 'startup_failure', 'error']);
const INFORMATIONAL = new Set(['neutral', 'skipped']);

export function normalizeCheck(check: RawCheck): CiCheckResult {
  const base = { name: check.name, source: check.source };
  if (check.source === 'status') {
    const state = check.status.toLowerCase();
    const reported = state;
    if (state === 'success') return { ...base, state: 'passed', informational: false, reported };
    if (state === 'pending') return { ...base, state: 'pending', informational: false, reported };
    if (state === 'failure' || state === 'error') return { ...base, state: 'failed', informational: false, reported };
    return { ...base, state: 'unknown', informational: false, reported };
  }

  const status = check.status.toLowerCase();
  const conclusion = check.conclusion?.toLowerCase() ?? null;
  const reported = conclusion ?? status;
  if (status !== 'completed') {
    return { ...base, state: PENDING.has(status) ? 'pending' : 'unknown', informational: false, reported };
  }
  if (conclusion === 'success') return { ...base, state: 'passed', informational: false, reported };
  if (conclusion === 'cancelled') return { ...base, state: 'cancelled', informational: false, reported };
  if (conclusion !== null && FAILED.has(conclusion)) return { ...base, state: 'failed', informational: false, reported };
  if (conclusion !== null && INFORMATIONAL.has(conclusion)) {
    return { ...base, state: 'unknown', informational: true, reported };
  }
  return { ...base, state: 'unknown', informational: false, reported };
}

/** The overall state, from the most serious finding down. */
export function aggregateCi(checks: readonly CiCheckResult[]): { overall: CiState; reason: CiStatus['reason'] } {
  if (checks.length === 0) return { overall: 'unavailable', reason: 'no-checks' };
  const weighted = checks.filter(check => !check.informational);
  if (weighted.length === 0) return { overall: 'unavailable', reason: 'only-informational' };
  const has = (state: CiState) => weighted.some(check => check.state === state);
  if (has('failed')) return { overall: 'failed', reason: null };
  if (has('cancelled')) return { overall: 'cancelled', reason: null };
  if (has('pending')) return { overall: 'pending', reason: null };
  if (has('unknown')) return { overall: 'unknown', reason: null };
  return { overall: 'passed', reason: null };
}

export interface ReadCiRequest {
  project: ProjectConfig;
  actor: Actor;
  slug: string;
  commit: string;
}

/** Reads CI for one commit, if the actor may. Never reports a read that failed as a result. */
export async function readCiStatus(host: CodeHost, request: ReadCiRequest): Promise<CiStatus> {
  const empty = (reason: CiStatus['reason'], authorization: AuthorizationDecision | null): CiStatus => ({
    overall: 'unavailable', commit: request.commit, checks: [], reason, authorization,
  });
  if (!checkSha(request.commit).ok || !checkSlug(request.slug).ok) return empty('invalid-request', null);

  const authorization = authorize({ actor: request.actor, capability: 'read_ci', project: request.project });
  if (authorization.outcome !== 'allowed') return empty('capability', authorization);

  const raw = await host.checks(request.slug, request.commit);
  if (!raw.ok) return empty(raw.failure, authorization);
  const checks = raw.value.map(normalizeCheck);
  const { overall, reason } = aggregateCi(checks);
  return { overall, commit: request.commit, checks, reason, authorization };
}
