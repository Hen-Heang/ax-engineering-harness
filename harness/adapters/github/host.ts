import { runProgram, type ProgramResult, type ProgramRunner } from '../../core/execution/program.js';
import { checkBranchName, checkSha, checkSlug } from '../../core/delivery/validate.js';
import type {
  AuthenticationState, CodeHost, HostFailure, HostResult, PullRequestSummary, RawCheck, RepositoryMetadata,
} from '../../core/delivery/hosts.js';

/**
 * GitHub, reached through the GitHub CLI.
 *
 * Authentication belongs to `gh`: this adapter never reads, stores, forwards, or
 * prints a token, and it has no code path that could. Whether `gh` is logged in is
 * answered by its exit status alone, with its output discarded, because `gh auth
 * status` names the account and the scopes.
 *
 * Every call is `gh api` with an explicit method and `-f` string fields, so a title
 * or body is one field value and never a file reference (`-F` would read `@path`),
 * and a read is always a GET. There is no merge, no release, no settings change, no
 * secret, and no delete here: none of them is a method on this object.
 */

const GH_ENV: NodeJS.ProcessEnv = {
  GH_PROMPT_DISABLED: '1',
  GH_NO_UPDATE_NOTIFIER: '1',
  GH_SPINNER_DISABLED: '1',
  GH_PAGER: 'cat',
  NO_COLOR: '1',
  CLICOLOR: '0',
};

export interface GitHubHostOptions {
  cwd: string;
  runner?: ProgramRunner;
  timeoutSeconds?: number;
}

function failureOf(result: ProgramResult): HostFailure {
  if (result.status === 'unavailable') return 'tool-missing';
  if (result.status === 'timed-out') return 'timed-out';
  if (result.outputTruncated) return 'truncated';
  // Only a status code is looked for in stderr; the text itself is never kept.
  if (/HTTP 401|HTTP 403|auth login|not logged in/i.test(result.stderr)) return 'unauthenticated';
  if (/HTTP 404/.test(result.stderr)) return 'not-found';
  return 'failed';
}

function json(result: ProgramResult): { ok: true; value: unknown } | { ok: false; failure: HostFailure } {
  if (result.status !== 'succeeded') return { ok: false, failure: failureOf(result) };
  if (result.outputTruncated) return { ok: false, failure: 'truncated' };
  try {
    return { ok: true, value: JSON.parse(result.stdout) as unknown };
  } catch {
    return { ok: false, failure: 'malformed' };
  }
}

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function pullRequest(value: unknown): PullRequestSummary | null {
  const item = record(value);
  const head = record(item?.['head']);
  const base = record(item?.['base']);
  const number = item?.['number'];
  const url = text(item?.['html_url']);
  const headRef = text(head?.['ref']);
  const baseRef = text(base?.['ref']);
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || url === null || headRef === null || baseRef === null) {
    return null;
  }
  if (!/^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9._/-]+$/.test(url)) return null;
  const merged = item?.['merged_at'] !== null && item?.['merged_at'] !== undefined;
  const state = text(item?.['state']);
  return {
    number, url, head: headRef, base: baseRef,
    state: merged ? 'merged' : state === 'open' ? 'open' : state === 'closed' ? 'closed' : 'unknown',
  };
}

const invalid = <T>(): HostResult<T> => ({ ok: false, failure: 'failed' });

export function githubHost(options: GitHubHostOptions): CodeHost {
  const runner = options.runner ?? runProgram;
  const gh = (args: string[]) => runner('gh', args, {
    cwd: options.cwd,
    timeoutSeconds: options.timeoutSeconds ?? 60,
    env: GH_ENV,
  });

  return {
    id: 'github',

    async authentication(): Promise<AuthenticationState> {
      const result = await gh(['auth', 'status', '--hostname', 'github.com']);
      if (result.status === 'unavailable') return 'tool-missing';
      return result.status === 'succeeded' ? 'available' : 'unavailable';
    },

    async repository(slug): Promise<HostResult<RepositoryMetadata>> {
      if (!checkSlug(slug).ok) return invalid();
      const parsed = json(await gh(['api', '--method', 'GET', `repos/${slug}`]));
      if (!parsed.ok) return parsed;
      const item = record(parsed.value);
      const name = text(item?.['full_name']);
      const defaultBranch = text(item?.['default_branch']);
      if (name === null) return { ok: false, failure: 'malformed' };
      return {
        ok: true,
        value: { slug: name, defaultBranch: defaultBranch !== null && checkBranchName(defaultBranch).ok ? defaultBranch : null },
      };
    },

    async openPullRequests(slug, head): Promise<HostResult<PullRequestSummary[]>> {
      if (!checkSlug(slug).ok || !checkBranchName(head).ok) return invalid();
      const owner = slug.split('/')[0] ?? '';
      const parsed = json(await gh([
        'api', '--method', 'GET', `repos/${slug}/pulls`,
        '-f', 'state=open', '-f', `head=${owner}:${head}`, '-f', 'per_page=100',
      ]));
      if (!parsed.ok) return parsed;
      if (!Array.isArray(parsed.value)) return { ok: false, failure: 'malformed' };
      const items = parsed.value.map(pullRequest);
      if (items.some(item => item === null)) return { ok: false, failure: 'malformed' };
      return { ok: true, value: items as PullRequestSummary[] };
    },

    async createPullRequest(slug, draft): Promise<HostResult<PullRequestSummary>> {
      if (!checkSlug(slug).ok || !checkBranchName(draft.head).ok || !checkBranchName(draft.base).ok) return invalid();
      const parsed = json(await gh([
        'api', '--method', 'POST', `repos/${slug}/pulls`,
        '-f', `title=${draft.title}`, '-f', `head=${draft.head}`, '-f', `base=${draft.base}`,
        '-f', `body=${draft.body}`,
      ]));
      if (!parsed.ok) return parsed;
      const created = pullRequest(parsed.value);
      return created === null ? { ok: false, failure: 'malformed' } : { ok: true, value: created };
    },

    async checks(slug, commit): Promise<HostResult<RawCheck[]>> {
      if (!checkSlug(slug).ok || !checkSha(commit).ok) return invalid();
      const runs = json(await gh([
        'api', '--method', 'GET', `repos/${slug}/commits/${commit}/check-runs`, '-f', 'per_page=100',
      ]));
      if (!runs.ok) return runs;
      const statuses = json(await gh(['api', '--method', 'GET', `repos/${slug}/commits/${commit}/status`]));
      if (!statuses.ok) return statuses;

      const runBody = record(runs.value);
      const runList = runBody?.['check_runs'];
      const total = runBody?.['total_count'];
      if (!Array.isArray(runList) || typeof total !== 'number') return { ok: false, failure: 'malformed' };
      // More check runs than one page holds would be a partial answer, and a partial
      // answer about CI is not one this adapter gives.
      if (total > runList.length) return { ok: false, failure: 'truncated' };

      const checks: RawCheck[] = [];
      for (const entry of runList) {
        const item = record(entry);
        const name = text(item?.['name']);
        const status = text(item?.['status']);
        const conclusion = item?.['conclusion'];
        if (name === null || status === null || (conclusion !== null && typeof conclusion !== 'string')) {
          return { ok: false, failure: 'malformed' };
        }
        checks.push({ name, source: 'check-run', status, conclusion: conclusion as string | null });
      }

      const statusBody = record(statuses.value);
      const statusList = statusBody?.['statuses'];
      const statusTotal = statusBody?.['total_count'];
      if (!Array.isArray(statusList)) return { ok: false, failure: 'malformed' };
      // The combined status holds at most one page too; a partial one is not an answer.
      if (typeof statusTotal === 'number' && statusTotal > statusList.length) return { ok: false, failure: 'truncated' };
      for (const entry of statusList) {
        const item = record(entry);
        const name = text(item?.['context']);
        const state = text(item?.['state']);
        if (name === null || state === null) return { ok: false, failure: 'malformed' };
        checks.push({ name, source: 'status', status: state, conclusion: null });
      }
      return { ok: true, value: checks };
    },
  };
}
