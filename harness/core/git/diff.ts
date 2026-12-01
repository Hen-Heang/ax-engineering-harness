import type { GitChange } from './state.js';
import type { GitClient } from './client.js';

/** One diff is deliberately bounded so a large generated file cannot fill a page. */
export const MAX_FILE_DIFF_BYTES = 128 * 1024;

export interface GitDiffPart {
  text: string;
  binary: boolean;
  truncated: boolean;
}

export interface GitFileDiff {
  path: string;
  staged: GitDiffPart | null;
  unstaged: GitDiffPart | null;
  untracked: GitDiffPart | null;
  unavailable: string | null;
}

function part(text: string, truncated: boolean): GitDiffPart {
  const binary = /^Binary files .* differ$/m.test(text) || /^GIT binary patch$/m.test(text);
  return { text: binary ? '' : text, binary, truncated };
}

/**
 * Read only the requested path's index and worktree diffs. External diff drivers,
 * textconv, colors, and rename detection are disabled; git receives one validated
 * path after `--`, never a shell command or caller-supplied option.
 */
export async function readGitFileDiff(git: GitClient, change: GitChange): Promise<GitFileDiff> {
  if (change.kind === 'conflicted') {
    return { path: change.path, staged: null, unstaged: null, untracked: null, unavailable: 'conflicted' };
  }

  if (change.kind === 'untracked') {
    const result = await git.run({ op: 'diff-untracked', path: change.path }, { timeoutSeconds: 10, maxOutputBytes: MAX_FILE_DIFF_BYTES });
    const expectedDifference = result.status === 'failed' && result.exitCode === 1 && /^diff --git /m.test(result.stdout);
    if (result.status !== 'succeeded' && !expectedDifference) {
      return { path: change.path, staged: null, unstaged: null, untracked: null, unavailable: result.status };
    }
    return { path: change.path, staged: null, unstaged: null, untracked: part(result.stdout, result.outputTruncated), unavailable: null };
  }

  const stagedChange = change.index !== ' ' && change.index !== '?' && change.index !== '!';
  const worktreeChange = change.worktree !== ' ' && change.worktree !== '?' && change.worktree !== '!';
  const [stagedResult, unstagedResult] = await Promise.all([
    stagedChange
      ? git.run({ op: 'diff', path: change.path, cached: true }, { timeoutSeconds: 10, maxOutputBytes: MAX_FILE_DIFF_BYTES })
      : Promise.resolve(null),
    worktreeChange
      ? git.run({ op: 'diff', path: change.path }, { timeoutSeconds: 10, maxOutputBytes: MAX_FILE_DIFF_BYTES })
      : Promise.resolve(null),
  ]);
  const failed = [stagedResult, unstagedResult].find(result => result && result.status !== 'succeeded');
  if (failed) return { path: change.path, staged: null, unstaged: null, untracked: null, unavailable: failed.status };

  return {
    path: change.path,
    staged: stagedResult ? part(stagedResult.stdout, stagedResult.outputTruncated) : null,
    unstaged: unstagedResult ? part(unstagedResult.stdout, unstagedResult.outputTruncated) : null,
    untracked: null,
    unavailable: null,
  };
}
