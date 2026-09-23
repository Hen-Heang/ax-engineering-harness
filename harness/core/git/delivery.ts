import { createHash } from 'node:crypto';
import { lstat, readFile, readlink, realpath } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { authorize, type Actor, type AuthorizationDecision } from '../permissions/authorize.js';
import {
  checkBranchName, checkCommitMessage, checkRemoteName, checkRepositoryPath, checkWorkingBranch,
  planDigest, VALUE_ISSUE_TEXT,
} from '../delivery/validate.js';
import { firstLine, nulEntries, type GitClient } from './client.js';
import { readRepositoryState, type GitChange, type GitRepositoryState } from './state.js';
import type { ProjectConfig } from '../../config/project.generated.js';

/**
 * Branch, commit and push as one planned, previewed, re-verified operation.
 *
 * Planning reads the repository and decides; it changes nothing. Execution plans
 * again from fresh state, refuses unless the result is byte-for-byte the plan the
 * person was shown — the digest they passed back — and only then takes each step,
 * checking after every one that it did what it was meant to. A commit that hooks
 * altered is not pushed; a staged set that is not exactly the named files is not
 * committed. Nothing is rolled back, because every rollback git offers rewrites
 * something, and the harness reports precisely where it stopped instead.
 */

export type GitDeliveryAction = 'CREATE_BRANCH' | 'STAGE_SELECTED_FILES' | 'COMMIT' | 'PUSH_BRANCH';

/** Which capability each action spends. Each is decided separately. */
export const GIT_ACTION_CAPABILITY: Readonly<Record<GitDeliveryAction, string>> = {
  CREATE_BRANCH: 'create_branch',
  STAGE_SELECTED_FILES: 'commit_worktree',
  COMMIT: 'commit_worktree',
  PUSH_BRANCH: 'push_working_branch',
};

/** Capabilities this operation can never use, evaluated on every plan so the answer is visible. */
export const GIT_FORBIDDEN_CAPABILITIES = ['direct_main_push', 'force_push'] as const;

export interface GitDeliveryRequest {
  /** Project root; must be the repository top level. */
  root: string;
  project: ProjectConfig;
  actor: Actor;
  branch: string;
  message: string;
  files: readonly string[];
  /** Push the branch after committing. */
  push: boolean;
  /** Overrides `delivery.git.remote`. */
  remote?: string;
  /** Explicit default branch, for a remote that does not record one. */
  defaultBranch?: string;
  platform?: NodeJS.Platform;
}

export interface SelectedFile {
  path: string;
  kind: GitChange['kind'];
  /** SHA-256 of the contents (or link target), or `deleted`. Binds the plan to what was reviewed. */
  fingerprint: string;
}

export interface Blocker {
  code: string;
  message: string;
}

export interface ActionDecision {
  action: GitDeliveryAction | 'FORBIDDEN';
  capability: string;
  decision: AuthorizationDecision;
}

export interface GitDeliveryPlan {
  ready: boolean;
  /** Present whenever the repository could be read; binds execution to this plan. */
  digest: string | null;
  repository: {
    name: string;
    branch: string | null;
    head: string | null;
    defaultBranch: GitRepositoryState['defaultBranch'] | null;
    remote: GitRepositoryState['remote'];
    counts: GitRepositoryState['counts'] | null;
  };
  branch: string;
  createBranch: boolean;
  message: string;
  files: SelectedFile[];
  /** Changed paths that were not selected. Reported, and never staged. */
  unrelated: string[];
  actions: GitDeliveryAction[];
  decisions: ActionDecision[];
  forbidden: ActionDecision[];
  blockers: Blocker[];
}

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const PRIVATE_KEY = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;

function inside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !rel.startsWith(`..${sep}`) && !/^[A-Za-z]:/.test(rel));
}

async function fingerprint(
  root: string,
  path: string,
  change: GitChange,
): Promise<{ ok: true; value: string } | { ok: false; blocker: Blocker }> {
  const absolute = join(root, ...path.split('/'));
  if (change.kind === 'deleted') {
    try {
      await lstat(absolute);
    } catch {
      return { ok: true, value: 'deleted' };
    }
  }

  /*
   * Containment is checked against the resolved parent directory, so a directory
   * symlink cannot carry a path that reads as inside the repository out of it.
   */
  let parent: string;
  try {
    parent = await realpath(dirname(absolute));
  } catch {
    return { ok: false, blocker: { code: 'path-unresolvable', message: `${path}: its directory cannot be resolved.` } };
  }
  if (!inside(root, parent)) {
    return { ok: false, blocker: { code: 'path-outside-repository', message: `${path}: resolves outside the repository through a symlink.` } };
  }

  let info;
  try {
    info = await lstat(absolute);
  } catch {
    return { ok: false, blocker: { code: 'path-missing', message: `${path}: does not exist, and git does not report it deleted.` } };
  }

  if (info.isSymbolicLink()) {
    let target: string;
    try {
      target = await realpath(absolute);
    } catch {
      return { ok: false, blocker: { code: 'symlink-unresolved', message: `${path}: is a symlink whose target cannot be resolved.` } };
    }
    if (!inside(root, target)) {
      return { ok: false, blocker: { code: 'symlink-escape', message: `${path}: is a symlink pointing outside the repository.` } };
    }
    const link = await readlink(absolute);
    return { ok: true, value: createHash('sha256').update(`link:${link}`).digest('hex') };
  }
  if (!info.isFile()) {
    return { ok: false, blocker: { code: 'not-a-file', message: `${path}: is not a regular file. Name files, not directories.` } };
  }
  if (info.size > MAX_FILE_BYTES) {
    return { ok: false, blocker: { code: 'file-too-large', message: `${path}: is larger than 20 MiB.` } };
  }
  const contents = await readFile(absolute);
  // Only a marker is looked for, and only whether it is present is reported.
  if (PRIVATE_KEY.test(contents.toString('latin1'))) {
    return { ok: false, blocker: { code: 'private-key-content', message: `${path}: contains a private key block and is never staged by AX.` } };
  }
  return { ok: true, value: createHash('sha256').update(contents).digest('hex') };
}

function decide(project: ProjectConfig, actor: Actor, capability: string): AuthorizationDecision {
  return authorize({ actor, capability, project });
}

/** Proposes a Git delivery. Reads only; starts no mutating git command. */
export async function planGitDelivery(git: GitClient, request: GitDeliveryRequest): Promise<GitDeliveryPlan> {
  const blockers: Blocker[] = [];
  const block = (code: string, message: string) => blockers.push({ code, message });

  const remoteName = request.remote ?? request.project.delivery?.git?.remote ?? 'origin';
  const remoteCheck = checkRemoteName(remoteName);
  if (!remoteCheck.ok) block('invalid-remote', `Remote "${remoteName}" ${VALUE_ISSUE_TEXT[remoteCheck.issue]}.`);

  const branchCheck = checkWorkingBranch(request.branch);
  if (!branchCheck.ok) block('invalid-branch', `Branch "${request.branch}" ${VALUE_ISSUE_TEXT[branchCheck.issue]}.`);

  /*
   * No files and a push is a retry of a push that failed after its commit was made.
   * It commits nothing, so it needs no message, and it is only accepted for the
   * branch already checked out when that branch is ahead of its remote.
   */
  const pushOnly = request.files.length === 0 && request.push;
  const messageCheck = pushOnly ? { ok: true as const, value: '' } : checkCommitMessage(request.message);
  if (!messageCheck.ok) block('invalid-message', `Commit message ${VALUE_ISSUE_TEXT[messageCheck.issue]}.`);

  let explicit: string | undefined;
  if (request.defaultBranch !== undefined) {
    const checked = checkBranchName(request.defaultBranch);
    if (checked.ok) explicit = checked.value;
    else block('invalid-default-branch', `Default branch "${request.defaultBranch}" ${VALUE_ISSUE_TEXT[checked.issue]}.`);
  }

  const paths: string[] = [];
  for (const file of request.files) {
    const checked = checkRepositoryPath(file, request.platform);
    if (!checked.ok) {
      block(checked.issue === 'secret-path' ? 'secret-path' : 'invalid-path', `${file} ${VALUE_ISSUE_TEXT[checked.issue]}.`);
      continue;
    }
    if (!paths.includes(checked.value)) paths.push(checked.value);
  }
  if (request.files.length === 0 && !request.push) {
    block('no-files', 'Name at least one file with --file. AX never stages a whole tree.');
  }

  const read = await readRepositoryState(git, {
    ...(remoteCheck.ok ? { remote: remoteName } : {}),
    ...(request.project.delivery?.git?.default_branch ? { declaredDefault: request.project.delivery.git.default_branch } : {}),
    ...(explicit ? { explicitDefault: explicit } : {}),
  });

  const empty: GitDeliveryPlan = {
    ready: false,
    digest: null,
    repository: { name: '', branch: null, head: null, defaultBranch: null, remote: null, counts: null },
    branch: request.branch,
    createBranch: false,
    message: messageCheck.ok ? messageCheck.value : request.message,
    files: [],
    unrelated: [],
    actions: [],
    decisions: [],
    forbidden: [],
    blockers,
  };

  if (read.kind === 'git-unavailable') {
    block('git-unavailable', `git could not be started (${read.code}).`);
    return empty;
  }
  if (read.kind === 'not-a-repository') {
    block('not-a-repository', 'This directory is not inside a git repository.');
    return empty;
  }
  const state = read;
  const repository = {
    name: state.root.split(/[\\/]/).pop() ?? state.root,
    branch: state.branch,
    head: state.head,
    defaultBranch: state.defaultBranch,
    remote: state.remote,
    counts: state.counts,
  };

  if (!state.matchesProjectRoot) {
    block('not-repository-root', 'The project root is not the repository top level. ax git runs only at the top level.');
  }
  if (!state.statusRead) block('status-unreadable', 'git status could not be read, so nothing can be planned safely.');
  if (state.head === null) block('no-commits', 'The repository has no commit yet. Make the first commit yourself.');
  if (state.inProgress.length > 0) {
    block('operation-in-progress', `A ${state.inProgress.join(' and ')} is in progress. Finish or abort it first.`);
  }
  if (state.counts.conflicted > 0) block('conflicts', 'The working tree has unresolved conflicts.');

  const defaultBranch = state.defaultBranch;
  if (defaultBranch.status === 'conflict') {
    const said = defaultBranch.evidence.map(item => `${item.source} says ${item.name}`).join(', ');
    block('default-branch-conflict', `The default branch is ambiguous: ${said}. Resolve the disagreement; AX will not choose.`);
  } else if (defaultBranch.status === 'unknown') {
    block('default-branch-unknown', 'The default branch is unknown: the remote records none and none is declared. Pass --default-branch.');
  }
  if (defaultBranch.name !== null && defaultBranch.name === request.branch) {
    block('default-branch', `"${request.branch}" is the default branch. Changes reach it through a pull request.`);
  }

  // The branch must be new, or the one already checked out.
  let createBranch = false;
  if (branchCheck.ok) {
    const onIt = state.branch === request.branch;
    if (!onIt) {
      const existing = firstLine(await git.run({ op: 'branch-sha', branch: request.branch }));
      if (existing !== null) {
        block('branch-exists', `Branch "${request.branch}" already exists. Check it out yourself, or choose a new name.`);
      } else {
        const format = await git.run({ op: 'check-ref-format', branch: request.branch });
        if (format.status !== 'succeeded') block('invalid-branch', `git rejects "${request.branch}" as a branch name.`);
        createBranch = true;
      }
    }
  }
  if (pushOnly && createBranch) {
    block('no-files', 'A new branch needs files to commit. Name them with --file; a push without files retries the current branch only.');
  }

  // Remote checks matter only when pushing.
  let remoteHead: string | null = null;
  if (request.push) {
    if (!state.remote?.exists) block('remote-missing', `Remote "${remoteName}" does not exist. Add it, or pass --no-push.`);
    if (state.remote?.mirror) block('remote-mirror', `Remote "${remoteName}" is a mirror, which pushes every ref. AX will not push to it.`);
    if (pushOnly && state.remote?.exists && branchCheck.ok && !createBranch) {
      const listed = firstLine(await git.run({ op: 'remote-branch', remote: remoteName, branch: request.branch }));
      remoteHead = listed?.split(/\s+/)[0] ?? null;
      if (remoteHead !== null && remoteHead === state.head) {
        block('nothing-to-push', `${remoteName}/${request.branch} is already at ${state.head?.slice(0, 12) ?? 'HEAD'}. There is nothing to push.`);
      }
    }
  }

  const byPath = new Map(state.changes.map(change => [change.path, change]));
  const files: SelectedFile[] = [];
  for (const path of paths) {
    const change = byPath.get(path);
    if (!change) {
      block('path-unchanged', `${path}: git reports no change to it.`);
      continue;
    }
    if (change.kind === 'conflicted') {
      block('path-conflicted', `${path}: has unresolved conflicts.`);
      continue;
    }
    const print = await fingerprint(state.root, path, change);
    if (!print.ok) {
      blockers.push(print.blocker);
      continue;
    }
    files.push({ path, kind: change.kind, fingerprint: print.value });
  }

  const selected = new Set(paths);
  const stagedElsewhere = state.changes.filter(change => change.staged && !selected.has(change.path));
  // A push-only plan commits nothing, so staged changes cannot ride along.
  if (!pushOnly && stagedElsewhere.length > 0) {
    block('unrelated-staged', `Already staged and not selected: ${stagedElsewhere.map(change => change.path).join(', ')}. `
      + 'A commit would include them. Unstage them yourself first.');
  }
  const unrelated = state.changes.filter(change => !selected.has(change.path)).map(change => change.path);

  const actions: GitDeliveryAction[] = pushOnly ? ['PUSH_BRANCH'] : [
    ...(createBranch ? ['CREATE_BRANCH' as const] : []),
    'STAGE_SELECTED_FILES',
    'COMMIT',
    ...(request.push ? ['PUSH_BRANCH' as const] : []),
  ];
  const decisions: ActionDecision[] = actions.map(action => ({
    action,
    capability: GIT_ACTION_CAPABILITY[action],
    decision: decide(request.project, request.actor, GIT_ACTION_CAPABILITY[action]),
  }));
  for (const { action, capability, decision } of decisions) {
    if (decision.outcome !== 'allowed') {
      block('capability', `${action} needs ${capability}: ${decision.outcome}${decision.outcome === 'denied' ? ` (${decision.reason})` : ''}.`);
    }
  }
  const forbidden: ActionDecision[] = GIT_FORBIDDEN_CAPABILITIES.map(capability => ({
    action: 'FORBIDDEN',
    capability,
    decision: decide(request.project, request.actor, capability),
  }));

  const digest = planDigest({
    kind: 'git-delivery',
    root: state.root,
    head: state.head,
    currentBranch: state.branch,
    defaultBranch: defaultBranch.name,
    remote: request.push ? remoteName : null,
    branch: request.branch,
    createBranch,
    message: messageCheck.ok ? messageCheck.value : null,
    files: files.map(file => [file.path, file.kind, file.fingerprint]),
    staged: state.changes.filter(change => change.staged).map(change => change.path).sort(),
    remoteHead,
    actions,
  });

  return {
    ready: blockers.length === 0,
    digest,
    repository,
    branch: request.branch,
    createBranch,
    message: messageCheck.ok ? messageCheck.value : request.message,
    files,
    unrelated,
    actions,
    decisions,
    forbidden,
    blockers,
  };
}

export interface GitStep {
  action: GitDeliveryAction | 'VERIFY';
  status: 'done' | 'failed' | 'skipped';
  code?: string;
}

export type GitExecutionOutcome = 'succeeded' | 'failed' | 'refused';

export interface GitExecutionResult {
  outcome: GitExecutionOutcome;
  /** Why it was refused or where it failed, as a stable code. */
  code: string | null;
  message: string | null;
  plan: GitDeliveryPlan;
  steps: GitStep[];
  commit: string | null;
  pushed: boolean;
  startedAt: string;
  finishedAt: string;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  const left = [...new Set(a)].sort();
  const right = [...new Set(b)].sort();
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

/**
 * Carries out a plan the person previewed, or refuses.
 *
 * `expectedDigest` is the plan identifier the preview printed. The plan is rebuilt
 * here from fresh state and compared, so anything that moved between preview and
 * execution — HEAD, the branch, a selected file's contents, the staged set — makes
 * this a different plan, and a different plan is refused rather than carried out.
 */
export async function executeGitDelivery(
  git: GitClient,
  request: GitDeliveryRequest,
  expectedDigest: string,
): Promise<GitExecutionResult> {
  const startedAt = new Date().toISOString();
  const steps: GitStep[] = [];
  const plan = await planGitDelivery(git, request);
  const done = (outcome: GitExecutionOutcome, code: string | null, message: string | null, commit: string | null = null, pushed = false): GitExecutionResult => ({
    outcome, code, message, plan, steps, commit, pushed, startedAt, finishedAt: new Date().toISOString(),
  });

  if (!plan.ready) return done('refused', 'plan-blocked', plan.blockers[0]?.message ?? 'The plan is blocked.');
  if (plan.digest !== expectedDigest) {
    return done('refused', 'plan-changed', 'The repository no longer matches the previewed plan. Preview again and review it.');
  }

  const fail = (action: GitStep['action'], code: string, message: string, commit: string | null = null) => {
    steps.push({ action, status: 'failed', code });
    return done('failed', code, message, commit);
  };

  if (plan.createBranch) {
    const created = await git.run({ op: 'switch-create', branch: plan.branch });
    if (created.status !== 'succeeded') return fail('CREATE_BRANCH', 'branch-create-failed', 'git could not create the branch.');
    if (firstLine(await git.run({ op: 'current-branch' })) !== plan.branch) {
      return fail('CREATE_BRANCH', 'branch-not-current', 'The new branch is not checked out.');
    }
    steps.push({ action: 'CREATE_BRANCH', status: 'done' });
  }

  // Immediately before mutating the index: HEAD must still be what was planned.
  if (firstLine(await git.run({ op: 'head' })) !== plan.repository.head) {
    return fail('VERIFY', 'head-changed', 'HEAD moved after the plan was checked.');
  }

  let commit = plan.repository.head;
  if (plan.actions.includes('COMMIT')) {
    const paths = plan.files.map(file => file.path);
    const added = await git.run({ op: 'add', paths });
    if (added.status !== 'succeeded') return fail('STAGE_SELECTED_FILES', 'stage-failed', 'git could not stage the selected files.');
    const staged = await git.run({ op: 'staged' });
    if (staged.status !== 'succeeded' || !sameSet(nulEntries(staged.stdout), paths)) {
      return fail('STAGE_SELECTED_FILES', 'staged-mismatch',
        'The staged set is not exactly the selected files, so nothing was committed. Inspect it with git status.');
    }
    steps.push({ action: 'STAGE_SELECTED_FILES', status: 'done' });

    const committed = await git.run({ op: 'commit' }, { stdin: `${plan.message}\n`, timeoutSeconds: 120 });
    if (committed.status !== 'succeeded') {
      return fail('COMMIT', 'commit-failed', 'git commit did not succeed. A hook, identity, or signing setting may have refused it.');
    }
    commit = firstLine(await git.run({ op: 'head' }));
    if (commit === null || commit === plan.repository.head) return fail('COMMIT', 'commit-missing', 'No new commit was produced.');

    // A hook can change the index. What was committed must be what was reviewed.
    const contents = await git.run({ op: 'commit-files', commit });
    if (contents.status !== 'succeeded' || !sameSet(nulEntries(contents.stdout), paths)) {
      return fail('COMMIT', 'commit-contents-mismatch',
        'The commit does not contain exactly the selected files, so it was not pushed.', commit);
    }
    steps.push({ action: 'COMMIT', status: 'done' });
  }

  if (!plan.actions.includes('PUSH_BRANCH') || commit === null) return done('succeeded', null, null, commit, false);

  const remoteName = plan.repository.remote?.name ?? 'origin';
  if (firstLine(await git.run({ op: 'current-branch' })) !== plan.branch) {
    return fail('PUSH_BRANCH', 'branch-changed', 'The checked-out branch changed before pushing.', commit);
  }
  const pushed = await git.run({ op: 'push', remote: remoteName, branch: plan.branch });
  if (pushed.status !== 'succeeded') {
    return fail('PUSH_BRANCH', pushed.status === 'timed-out' ? 'push-timed-out' : 'push-failed',
      'The commit exists locally, but the push did not succeed. Nothing was forced.', commit);
  }
  const remote = firstLine(await git.run({ op: 'remote-branch', remote: remoteName, branch: plan.branch }));
  if (remote?.split(/\s+/)[0] !== commit) {
    return fail('PUSH_BRANCH', 'push-unverified', 'The remote branch does not point at the new commit.', commit);
  }
  steps.push({ action: 'PUSH_BRANCH', status: 'done' });
  return done('succeeded', null, null, commit, true);
}
