/**
 * What delivery needs from a code host and a deployment provider, stated without
 * naming one.
 *
 * Core defines these interfaces and decides; an adapter implements them and carries
 * out exactly what it is asked. The CLI composes the two, so core never imports a
 * vendor, and a test can hand core a fake that records what it was asked to do
 * without contacting anything.
 */

export type HostFailure =
  /** The host's tool is not installed, or could not be started. */
  | 'tool-missing'
  /** The tool is installed but has no usable authentication. */
  | 'unauthenticated'
  | 'not-found'
  /** The host answered, but not with something this adapter recognises. */
  | 'malformed'
  /** The answer was larger than the adapter will hold. */
  | 'truncated'
  | 'timed-out'
  | 'failed';

export type HostResult<T> = { ok: true; value: T } | { ok: false; failure: HostFailure };

export type AuthenticationState = 'available' | 'unavailable' | 'tool-missing';

export interface RepositoryMetadata {
  slug: string;
  /** Null when the host did not say. */
  defaultBranch: string | null;
}

export interface PullRequestSummary {
  number: number;
  url: string;
  head: string;
  base: string;
  state: 'open' | 'closed' | 'merged' | 'unknown';
}

export interface PullRequestDraft {
  head: string;
  base: string;
  title: string;
  body: string;
}

/** A check exactly as the host reported it, before normalisation. */
export interface RawCheck {
  name: string;
  source: 'check-run' | 'status';
  /** `queued`, `in_progress`, `completed` for a check run; `pending` etc. for a status. */
  status: string;
  /** Null until a check run completes. */
  conclusion: string | null;
}

export interface CodeHost {
  /** A short identifier such as `github`, for reports. */
  readonly id: string;
  /** Whether authentication is usable. Never reveals the credential. */
  authentication(): Promise<AuthenticationState>;
  repository(slug: string): Promise<HostResult<RepositoryMetadata>>;
  openPullRequests(slug: string, head: string): Promise<HostResult<PullRequestSummary[]>>;
  createPullRequest(slug: string, draft: PullRequestDraft): Promise<HostResult<PullRequestSummary>>;
  checks(slug: string, commit: string): Promise<HostResult<RawCheck[]>>;
}
