import { authorize, type Actor, type AuthorizationDecision, type HumanApproval } from '../permissions/authorize.js';
import { firstLine, type GitClient } from '../git/client.js';
import { readRepositoryState, resolveDefaultBranch } from '../git/state.js';
import { qualityEvidence, type QualityEvidence } from './evidence.js';
import {
  checkBody, checkBranchName, checkRemoteName, checkSha, checkTitle, isReservedBranch, planDigest,
  VALUE_ISSUE_TEXT,
} from './validate.js';
import type { Blocker } from '../git/delivery.js';
import type { CodeHost, PullRequestSummary } from './hosts.js';
import type { ProjectConfig } from '../../config/project.generated.js';

/**
 * Proposing a pushed branch for review, bound to one commit and one approval.
 *
 * A pull request asks other people to act, so the policy requires a person to
 * approve it. The approval is bound to the plan's digest, which covers repository,
 * head, base, commit, title and body: an approval for one branch or one commit is
 * not an approval for another, and there is nothing stored that outlives the call.
 * Merging is not an operation here and cannot be requested.
 */

export const PULL_REQUEST_CAPABILITY = 'create_pull_request';

export interface PullRequestRequest {
  root: string;
  project: ProjectConfig;
  actor: Actor;
  title: string;
  body: string;
  /** Defaults to the checked-out branch. */
  head?: string;
  /** Defaults to the repository's default branch, from evidence. */
  base?: string;
  /** When given, the head must point at exactly this commit. */
  commit?: string;
  remote?: string;
  approval?: HumanApproval;
}

export interface PullRequestPlan {
  ready: boolean;
  /** Ready and authorised: the only state in which a pull request may be created. */
  executable: boolean;
  digest: string | null;
  slug: string | null;
  head: string | null;
  base: string | null;
  commit: string | null;
  title: string;
  body: string;
  pushed: boolean;
  quality: QualityEvidence | null;
  review: 'not-recorded';
  existing: PullRequestSummary | null;
  authorization: AuthorizationDecision | null;
  blockers: Blocker[];
  warnings: string[];
}

export async function planPullRequest(
  git: GitClient,
  host: CodeHost,
  request: PullRequestRequest,
): Promise<PullRequestPlan> {
  const blockers: Blocker[] = [];
  const warnings: string[] = [];
  const block = (code: string, message: string) => blockers.push({ code, message });

  const title = checkTitle(request.title);
  if (!title.ok) block('invalid-title', `Title ${VALUE_ISSUE_TEXT[title.issue]}.`);
  const body = checkBody(request.body);
  if (!body.ok) block('invalid-body', `Body ${VALUE_ISSUE_TEXT[body.issue]}.`);

  const plan: PullRequestPlan = {
    ready: false, executable: false, digest: null, slug: null, head: null, base: null, commit: null,
    title: title.ok ? title.value : request.title, body: body.ok ? body.value : request.body,
    pushed: false, quality: null, review: 'not-recorded', existing: null, authorization: null,
    blockers, warnings,
  };

  const remoteName = request.remote ?? request.project.delivery?.git?.remote ?? 'origin';
  if (!checkRemoteName(remoteName).ok) {
    block('invalid-remote', `Remote "${remoteName}" is not a valid remote name.`);
    return plan;
  }
  const read = await readRepositoryState(git, { remote: remoteName });
  if (read.kind !== 'repository') {
    block(read.kind, read.kind === 'not-a-repository' ? 'This directory is not inside a git repository.' : 'git could not be started.');
    return plan;
  }
  if (!read.matchesProjectRoot) block('not-repository-root', 'The project root is not the repository top level.');
  if (!read.remote?.exists) {
    block('remote-missing', `Remote "${remoteName}" does not exist.`);
    return plan;
  }
  const slug = read.remote.slug;
  if (slug === null) {
    block('not-github', `Remote "${remoteName}" is not a github.com repository, which is the only host AX supports.`);
    return plan;
  }
  plan.slug = slug;

  // Reading GitHub is itself a capability; without it, GitHub is not contacted at all.
  const readDecision = authorize({ actor: request.actor, capability: 'github_read', project: request.project });
  if (readDecision.outcome !== 'allowed') {
    plan.authorization = readDecision;
    block('capability', `github_read is ${readDecision.outcome}${readDecision.outcome === 'denied' ? ` (${readDecision.reason})` : ''}; GitHub was not contacted.`);
    return plan;
  }

  const github = await host.repository(slug);
  if (!github.ok) {
    block(`host-${github.failure}`, `GitHub repository metadata could not be read (${github.failure}).`);
    return plan;
  }
  const evidence = [
    ...(github.value.defaultBranch ? [{ source: 'github' as const, name: github.value.defaultBranch }] : []),
    ...read.defaultBranch.evidence.filter(item => item.source === 'remote-head'),
    ...(request.project.delivery?.git?.default_branch
      ? [{ source: 'declared' as const, name: request.project.delivery.git.default_branch }]
      : []),
  ];
  const defaultBranch = resolveDefaultBranch(evidence);

  const head = request.head ?? read.branch;
  if (head === null || head === undefined) {
    block('detached-head', 'HEAD is detached. Name the branch with --head.');
    return plan;
  }
  const headCheck = checkBranchName(head);
  if (!headCheck.ok) {
    block('invalid-head', `Head "${head}" ${VALUE_ISSUE_TEXT[headCheck.issue]}.`);
    return plan;
  }
  plan.head = head;

  let base = request.base ?? null;
  if (base === null) {
    if (defaultBranch.status === 'known') base = defaultBranch.name;
    else if (defaultBranch.status === 'conflict') {
      block('default-branch-conflict', 'The default branch is ambiguous between GitHub, the remote, and the declaration. Pass --base.');
    } else block('default-branch-unknown', 'The default branch is unknown. Pass --base.');
  }
  if (base !== null) {
    const baseCheck = checkBranchName(base);
    if (!baseCheck.ok) block('invalid-base', `Base "${base}" ${VALUE_ISSUE_TEXT[baseCheck.issue]}.`);
    else plan.base = base;
  }
  if (plan.base !== null && plan.base === head) block('same-branch', 'Head and base are the same branch.');
  if (defaultBranch.name !== null && head === defaultBranch.name) {
    block('head-is-default', 'The head is the default branch. Propose a working branch.');
  }
  if (isReservedBranch(head)) block('head-reserved', `"${head}" is a reserved long-lived branch name.`);

  const commit = firstLine(await git.run({ op: 'branch-sha', branch: head }));
  if (commit === null) {
    block('branch-missing', `Branch "${head}" does not exist locally.`);
    return plan;
  }
  plan.commit = commit;
  if (request.commit !== undefined) {
    if (!checkSha(request.commit).ok) block('invalid-commit', 'The expected commit is not a full 40-character SHA.');
    else if (request.commit !== commit) block('commit-mismatch', `"${head}" points at ${commit.slice(0, 12)}, not the expected commit.`);
  }
  const reachable = await git.run({ op: 'is-ancestor', commit, branch: head });
  if (reachable.status !== 'succeeded') block('commit-unreachable', 'The commit is not reachable from the head branch.');

  const remote = firstLine(await git.run({ op: 'remote-branch', remote: remoteName, branch: head }));
  const remoteSha = remote?.split(/\s+/)[0] ?? null;
  if (remoteSha === null) block('not-pushed', `"${head}" has not been pushed to ${remoteName}. Run ax git first.`);
  else if (remoteSha !== commit) block('push-stale', `${remoteName}/${head} is not at the local commit. Push it first.`);
  else plan.pushed = true;

  const open = await host.openPullRequests(slug, head);
  if (!open.ok) block(`host-${open.failure}`, `Open pull requests could not be read (${open.failure}).`);
  else if (open.value.length > 0) {
    plan.existing = open.value[0] ?? null;
    block('pull-request-exists', `Pull request #${open.value[0]?.number} is already open for "${head}".`);
  }

  plan.quality = await qualityEvidence(request.root, commit);
  if (plan.quality.status === 'failed') {
    block('quality-failed', 'The last quality run recorded for this commit failed.');
  } else if (plan.quality.status !== 'passed') {
    warnings.push(`No passing quality run is recorded for ${commit.slice(0, 12)} (${plan.quality.status}). CI is then the only verification.`);
  }

  plan.digest = planDigest({
    kind: 'pull-request', slug, head, base: plan.base, commit, title: plan.title, body: plan.body,
  });
  plan.authorization = authorize({
    actor: request.actor,
    capability: PULL_REQUEST_CAPABILITY,
    project: request.project,
    binding: plan.digest,
    ...(request.approval === undefined ? {} : { approval: request.approval }),
  });
  if (plan.authorization.outcome === 'denied') {
    block('capability', `${PULL_REQUEST_CAPABILITY} is denied (${plan.authorization.reason}).`);
  }

  plan.ready = blockers.length === 0;
  plan.executable = plan.ready && plan.authorization.outcome === 'allowed';
  return plan;
}

export interface PullRequestExecutionResult {
  outcome: 'succeeded' | 'failed' | 'refused';
  code: string | null;
  message: string | null;
  plan: PullRequestPlan;
  pullRequest: PullRequestSummary | null;
  startedAt: string;
  finishedAt: string;
}

/**
 * Creates the previewed pull request, or refuses.
 *
 * The plan is rebuilt with the approval, so the approval is checked against the
 * digest of the state that exists now rather than the state it was granted for.
 */
export async function executePullRequest(
  git: GitClient,
  host: CodeHost,
  request: PullRequestRequest,
  expectedDigest: string,
): Promise<PullRequestExecutionResult> {
  const startedAt = new Date().toISOString();
  const plan = await planPullRequest(git, host, request);
  const done = (outcome: PullRequestExecutionResult['outcome'], code: string | null, message: string | null, pullRequest: PullRequestSummary | null = null): PullRequestExecutionResult => ({
    outcome, code, message, plan, pullRequest, startedAt, finishedAt: new Date().toISOString(),
  });

  if (!plan.ready) return done('refused', 'plan-blocked', plan.blockers[0]?.message ?? 'The plan is blocked.');
  if (plan.digest !== expectedDigest) {
    return done('refused', 'plan-changed', 'The pull request no longer matches the previewed plan. Preview again.');
  }
  if (!plan.executable || plan.slug === null || plan.head === null || plan.base === null) {
    return done('refused', 'approval-required', 'create_pull_request needs an approval bound to this exact plan.');
  }

  const created = await host.createPullRequest(plan.slug, {
    head: plan.head, base: plan.base, title: plan.title, body: plan.body,
  });
  if (!created.ok) return done('failed', `host-${created.failure}`, `GitHub did not create the pull request (${created.failure}).`);
  if (created.value.head !== plan.head || created.value.base !== plan.base) {
    return done('failed', 'result-mismatch', 'GitHub reported a pull request for a different head or base.', created.value);
  }
  return done('succeeded', null, null, created.value);
}
