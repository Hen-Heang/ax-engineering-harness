import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { cleanExport, deployArgs, gitSource, insideGitCheckout, publishBlockers, stageExport, vercelInvocation } from '../scripts/publish.mjs';

/*
 * `vercel link` drops a `.env.local` holding a Vercel token into the folder it links,
 * and that folder is the published website. The publish script must remove it.
 */
test('the files the Vercel CLI leaves are removed before an upload, and the site is kept', async t => {
  const out = await mkdtemp(join(tmpdir(), 'ax-showcase-out-'));
  t.after(() => rm(out, { recursive: true, force: true }));
  await writeFile(join(out, 'index.html'), '<!doctype html>');
  await writeFile(join(out, '.env.local'), 'VERCEL_OIDC_TOKEN=placeholder\n');
  await writeFile(join(out, '.env.production'), 'X=1\n');
  await writeFile(join(out, '.gitignore'), '.vercel\n.env*\n');
  await mkdir(join(out, '.vercel'));
  await writeFile(join(out, '.vercel', 'project.json'), '{}');

  const result = cleanExport(out);
  assert.deepEqual(result.removed.sort(), ['.env.local', '.env.production', '.gitignore']);
  assert.deepEqual(result.unexpected, []);
  assert.deepEqual((await readdir(out)).sort(), ['.vercel', 'index.html']);
});

test('any other hidden file is reported, so the upload can be refused', async t => {
  const out = await mkdtemp(join(tmpdir(), 'ax-showcase-out-'));
  t.after(() => rm(out, { recursive: true, force: true }));
  await writeFile(join(out, 'index.html'), '<!doctype html>');
  await writeFile(join(out, '.npmrc'), '//registry/:_authToken=placeholder\n');
  assert.deepEqual(cleanExport(out).unexpected, ['.npmrc']);
  assert.ok(existsSync(join(out, '.npmrc')), 'an unknown file is reported, not silently deleted');
});

/*
 * The project has no Git integration, so the script records the source commit itself.
 */
const commit = 'a'.repeat(40);
const releasable = { commit, branch: 'main', dirty: false, pushed: true };

test('a deployment records its source commit and branch as metadata', () => {
  assert.deepEqual(deployArgs(releasable), [
    'deploy', '--prod', '--yes',
    '--meta', `sourceCommit=${commit}`,
    '--meta', 'sourceBranch=main',
  ]);
});

test('only a clean, pushed main may be published, and every reason is reported', () => {
  assert.deepEqual(publishBlockers(releasable), []);
  assert.equal(publishBlockers(null).length, 1, 'outside Git there is no source to name');
  const reasons = (source: typeof releasable) => publishBlockers(source).join('\n');
  assert.match(reasons({ ...releasable, branch: 'feature/x' }), /feature\/x, not main/);
  assert.match(reasons({ ...releasable, branch: 'detached' }), /detached, not main/);
  assert.match(reasons({ ...releasable, dirty: true }), /uncommitted or untracked/);
  assert.match(reasons({ ...releasable, pushed: false }), /not on origin\/main/);
  assert.equal(
    publishBlockers({ commit, branch: 'feature/x', dirty: true, pushed: false }).length,
    3,
    'all blockers are listed at once, not one per attempt',
  );
});

test('the source is read from the checkout, including untracked files and the remote', async t => {
  const repo = await mkdtemp(join(tmpdir(), 'ax-showcase-git-'));
  t.after(() => rm(repo, { recursive: true, force: true }));
  assert.equal(gitSource(repo), null, 'an empty folder outside any checkout has no source');

  const git = (...args: string[]) => {
    const result = spawnSync(
      'git',
      ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args],
      { cwd: repo, encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('init', '--quiet', '--initial-branch=main');
  await writeFile(join(repo, 'index.html'), '<!doctype html>');
  git('add', 'index.html');
  git('commit', '--quiet', '-m', 'init');
  const head = git('rev-parse', 'HEAD');

  assert.deepEqual(gitSource(repo), { commit: head, branch: 'main', dirty: false, pushed: false },
    'with no origin/main the commit is not known to be pushed');
  git('update-ref', 'refs/remotes/origin/main', head);
  assert.deepEqual(gitSource(repo), { commit: head, branch: 'main', dirty: false, pushed: true });

  await writeFile(join(repo, 'notes.txt'), 'untracked');
  assert.equal(gitSource(repo)?.dirty, true, 'an untracked file can change a build');
  await rm(join(repo, 'notes.txt'));
  await writeFile(join(repo, 'index.html'), '<!doctype html><title>changed</title>');
  assert.equal(gitSource(repo)?.dirty, true);
  git('checkout', '--quiet', '--', 'index.html');

  await writeFile(join(repo, 'later.html'), '<!doctype html>');
  git('add', 'later.html');
  git('commit', '--quiet', '-m', 'unpushed');
  assert.equal(gitSource(repo)?.pushed, false, 'a commit ahead of origin/main is not pushed');

  git('checkout', '--quiet', '--detach', 'HEAD');
  assert.equal(gitSource(repo)?.branch, 'detached');
});

/*
 * On Windows the CLI is `vercel.cmd`, which Node starts only through a shell, so the
 * arguments must be safe to put on a command line.
 */
test('the Vercel CLI is started directly on POSIX and through a guarded shell on Windows', () => {
  const args = deployArgs(releasable);
  assert.deepEqual(vercelInvocation(args, 'linux'), { command: 'vercel', args, shell: false });
  assert.deepEqual(vercelInvocation(args, 'darwin'), { command: 'vercel', args, shell: false });
  assert.deepEqual(vercelInvocation(args, 'win32'), {
    command: `vercel.cmd deploy --prod --yes --meta sourceCommit=${commit} --meta sourceBranch=main`,
    args: [],
    shell: true,
  });
  assert.equal(
    vercelInvocation(['link', '--yes', '--project', 'axweft-showcase'], 'win32').command,
    'vercel.cmd link --yes --project axweft-showcase',
  );
  for (const unsafe of ['main & calc', 'a"b', 'x|y', '%PATH%', 'a b', '']) {
    assert.throws(() => vercelInvocation(['deploy', unsafe], 'win32'), /through a shell/, unsafe);
  }
});

/*
 * Linking a folder inside this repository let the Vercel CLI connect the GitHub repository
 * to the project, so the upload is staged in a temporary folder outside any checkout.
 */
test('the export is staged without hidden files, and only into an empty folder', async t => {
  const out = await mkdtemp(join(tmpdir(), 'ax-showcase-out-'));
  const staging = await mkdtemp(join(tmpdir(), 'ax-showcase-stage-'));
  t.after(() => Promise.all([rm(out, { recursive: true, force: true }), rm(staging, { recursive: true, force: true })]));
  await writeFile(join(out, 'index.html'), '<!doctype html>');
  await mkdir(join(out, 'reference'));
  await writeFile(join(out, 'reference', 'index.html'), '<!doctype html>');
  await writeFile(join(out, '.env.local'), 'VERCEL_OIDC_TOKEN=placeholder\n');
  await mkdir(join(out, '.vercel'));
  await writeFile(join(out, '.vercel', 'project.json'), '{}');

  stageExport(out, staging);
  assert.deepEqual((await readdir(staging)).sort(), ['index.html', 'reference']);
  assert.deepEqual(await readdir(join(staging, 'reference')), ['index.html']);
  assert.throws(() => stageExport(out, staging), /not empty/, 'a used folder is never reused');
});

test('a folder inside a Git checkout is recognised, and a fresh temporary folder is not', async t => {
  const outside = await mkdtemp(join(tmpdir(), 'ax-showcase-stage-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  assert.equal(insideGitCheckout(fileURLToPath(new URL('.', import.meta.url))), true, 'this test file is in the repository');
  assert.equal(insideGitCheckout(outside), false);
});
