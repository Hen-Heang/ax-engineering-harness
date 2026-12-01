import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gitArgv, gitClient, MAX_FILE_DIFF_BYTES, readGitFileDiff, readRepositoryState } from '../index.js';

function sh(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

test('diff operations are fixed, read-only vectors for one validated path', () => {
  const path = 'src/file name.ts';
  const staged = gitArgv({ op: 'diff', path, cached: true });
  assert.ok(staged.includes('--no-ext-diff'));
  assert.ok(staged.includes('--no-textconv'));
  assert.ok(staged.includes('--cached'));
  assert.deepEqual(staged.slice(-2), ['--', path]);

  const untracked = gitArgv({ op: 'diff-untracked', path });
  assert.ok(untracked.includes('--no-index'));
  assert.ok(untracked.includes('--no-ext-diff'));
  assert.ok(untracked.includes('--no-textconv'));
  assert.deepEqual(untracked.slice(-3), ['--', '/dev/null', path]);
  assert.throws(() => gitArgv({ op: 'diff', path: '../outside.txt' }), /unchecked path/);
  assert.throws(() => gitArgv({ op: 'diff', path: '.env.local' }), /unchecked path/);
});

test('staged, unstaged, untracked, binary and oversized changes are read with bounds', async t => {
  const base = await mkdtemp(join(tmpdir(), 'ax-git-diff-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  sh(base, 'init', '-q', '-b', 'main');
  sh(base, 'config', 'user.name', 'AX Test');
  sh(base, 'config', 'user.email', 'ax@example.invalid');
  sh(base, 'config', 'commit.gpgsign', 'false');
  await writeFile(join(base, 'app.ts'), 'export const value = 1;\n');
  sh(base, 'add', '--', 'app.ts');
  sh(base, 'commit', '-q', '-m', 'initial');

  await writeFile(join(base, 'app.ts'), 'export const value = 2;\n');
  sh(base, 'add', '--', 'app.ts');
  await writeFile(join(base, 'app.ts'), 'export const value = 3;\n');
  await writeFile(join(base, 'new.txt'), 'new content\n');
  await writeFile(join(base, 'binary.dat'), Buffer.from([0, 1, 2, 3]));
  await writeFile(join(base, 'large.txt'), 'x'.repeat(256 * 1024));

  const git = gitClient(base);
  const state = await readRepositoryState(git);
  assert.equal(state.kind, 'repository');
  if (state.kind !== 'repository') return;
  const stagedAndEdited = state.changes.find(change => change.path === 'app.ts');
  const newText = state.changes.find(change => change.path === 'new.txt');
  const newBinary = state.changes.find(change => change.path === 'binary.dat');
  const tooLarge = state.changes.find(change => change.path === 'large.txt');
  assert.ok(stagedAndEdited && newText && newBinary && tooLarge);

  const combined = await readGitFileDiff(git, stagedAndEdited);
  assert.match(combined.staged?.text ?? '', /value = 2/);
  assert.match(combined.unstaged?.text ?? '', /value = 3/);
  assert.equal(combined.unavailable, null);

  const untracked = await readGitFileDiff(git, newText);
  assert.match(untracked.untracked?.text ?? '', /\+new content/, JSON.stringify(untracked));
  assert.equal(untracked.untracked?.truncated, false);

  const binary = await readGitFileDiff(git, newBinary);
  assert.equal(binary.untracked?.binary, true);
  assert.equal(binary.untracked?.text, '');

  const large = await readGitFileDiff(git, tooLarge);
  assert.equal(large.untracked?.truncated, true);
  assert.ok(Buffer.byteLength(large.untracked?.text ?? '') <= MAX_FILE_DIFF_BYTES);
});
