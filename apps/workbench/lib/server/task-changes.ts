import {
  isHarnessRecord, isSecretPath, readGitFileDiff, readRepositoryState, gitClient,
  checkRepositoryPath, type GitChange, type GitFileDiff,
} from '@ax-harness/core';
import type { WorkbenchProject } from '@ax-harness/core';
import { checkProjectRoot } from './roots';

export const MAX_TASK_CHANGE_FILES = 200;

export interface TaskChangesSnapshot {
  branch: string | null;
  head: string | null;
  changes: Array<Pick<GitChange, 'path' | 'kind' | 'index' | 'worktree' | 'staged'>>;
  hasMore: boolean;
  diff: GitFileDiff | null;
}

export type TaskChangesResult =
  | { ok: true; snapshot: TaskChangesSnapshot }
  | { ok: false; reason: 'root-unavailable' | 'not-a-repository' | 'repository-root-mismatch' | 'status-unavailable' | 'file-not-changed' | 'diff-unavailable' };

/** Read only the registered project's current status and, optionally, one changed file. */
export async function taskChanges(
  project: WorkbenchProject,
  workbenchHome: string,
  selectedPath?: string,
): Promise<TaskChangesResult> {
  const checked = await checkProjectRoot(project.root, workbenchHome);
  if (!checked.ok || checked.root !== project.root) return { ok: false, reason: 'root-unavailable' };

  const git = gitClient(checked.root, { timeoutSeconds: 10 });
  const repository = await readRepositoryState(git);
  if (repository.kind !== 'repository') return { ok: false, reason: 'not-a-repository' };
  if (!repository.matchesProjectRoot) return { ok: false, reason: 'repository-root-mismatch' };
  if (!repository.statusRead) return { ok: false, reason: 'status-unavailable' };

  // Never return credential-like paths or Axweft's own local run records.
  const visible = repository.changes.filter(change => {
    const checkedPath = checkRepositoryPath(change.path);
    return checkedPath.ok && checkedPath.value === change.path && !isSecretPath(change.path) && !isHarnessRecord(change.path);
  });
  const selected = selectedPath === undefined ? null : visible.find(change => change.path === selectedPath) ?? null;
  if (selectedPath !== undefined && selected === null) return { ok: false, reason: 'file-not-changed' };

  const diff = selected ? await readGitFileDiff(git, selected) : null;

  return {
    ok: true,
    snapshot: {
      branch: repository.branch,
      head: repository.head,
      changes: visible.slice(0, MAX_TASK_CHANGE_FILES).map(({ path, kind, index, worktree, staged }) => ({ path, kind, index, worktree, staged })),
      hasMore: visible.length > MAX_TASK_CHANGE_FILES,
      diff,
    },
  };
}
