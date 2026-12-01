// Publishes the static showcase: uploads apps/showcase/out/ to the Vercel project
// `axweft-showcase` as a production deployment. Nothing builds the repository remotely.
//
//   npm run showcase            # build first
//   npm run showcase:publish    # then publish (a deployment: needs explicit approval)
//
// Needs the Vercel CLI on PATH, signed in to the account that owns the project.
//
// The upload is made from a copy of out/ in a new temporary folder outside any Git
// checkout, never from out/ itself. Linking a folder inside this repository let the CLI
// connect the GitHub repository to the project, which made Vercel try to build the whole
// repository on every push. The copy holds no hidden file; `vercel link` then writes a
// `.env.local` holding a Vercel token and a `.gitignore` into it, both are removed before
// the upload (which is refused if any other hidden file appears; only `.vercel/` may stay,
// and Vercel never uploads it), and the whole folder is deleted afterwards.
//
// The project has no Git integration, so Vercel cannot tell which commit a deployment
// came from. The script publishes only from a clean `main` whose commit is already on
// `origin/main` (as last fetched), and records that commit and branch as deployment
// metadata (`vercel deploy --meta`), so every deployment names a commit anyone can check
// out and rebuild. The check covers the checkout, not `out/` itself: build with
// `npm run showcase` right before publishing.
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PROJECT = 'axweft-showcase';
export const RELEASE_BRANCH = 'main';
export const RELEASE_REMOTE_REF = `origin/${RELEASE_BRANCH}`;

/** Removes what the Vercel CLI leaves in a linked folder, and lists any other hidden file. */
export function cleanExport(directory) {
  const removed = [];
  for (const name of readdirSync(directory)) {
    if (name.startsWith('.env') || name === '.gitignore') {
      rmSync(join(directory, name), { recursive: true, force: true });
      removed.push(name);
    }
  }
  const unexpected = readdirSync(directory).filter(name => name.startsWith('.') && name !== '.vercel');
  return { removed, unexpected };
}

/**
 * Reads the checkout's commit, branch, whether it has uncommitted or untracked (not ignored)
 * files, and whether the commit is on `origin/main` as last fetched. Null outside Git.
 */
export function gitSource(cwd) {
  const git = args => spawnSync('git', args, { cwd, encoding: 'utf8' });
  const output = args => {
    const result = git(args);
    return result.status === 0 ? result.stdout.trim() : null;
  };
  const commit = output(['rev-parse', 'HEAD']);
  if (!commit) return null;
  const branch = output(['rev-parse', '--abbrev-ref', 'HEAD']);
  const status = output(['status', '--porcelain']);
  const pushed = git(['merge-base', '--is-ancestor', 'HEAD', RELEASE_REMOTE_REF]).status === 0;
  return {
    commit,
    branch: branch && branch !== 'HEAD' ? branch : 'detached',
    dirty: status !== '',
    pushed,
  };
}

/** Why the checkout may not be published; empty when it may. */
export function publishBlockers(source) {
  if (!source) return ['out/ is not inside a Git checkout, so the deployment could not name its source.'];
  const blockers = [];
  if (source.branch !== RELEASE_BRANCH) {
    blockers.push(`The checkout is on ${source.branch}, not ${RELEASE_BRANCH}. Publish only from ${RELEASE_BRANCH}.`);
  }
  if (source.dirty) {
    blockers.push('The working tree has uncommitted or untracked files. Commit or stash them, then rebuild.');
  }
  if (!source.pushed) {
    blockers.push(`${source.commit} is not on ${RELEASE_REMOTE_REF}. Push it (and fetch) so others can rebuild it.`);
  }
  return blockers;
}

/** The `vercel deploy` arguments, recording the source commit and branch as metadata. */
export function deployArgs(source) {
  return [
    'deploy', '--prod', '--yes',
    '--meta', `sourceCommit=${source.commit}`,
    '--meta', `sourceBranch=${source.branch}`,
  ];
}

/**
 * How to start the Vercel CLI. On Windows it is installed as `vercel.cmd`, which Node can
 * start only through a shell. The script builds that command line itself, so every
 * argument must be plain (letters, digits and `-_.=/`) or the call is refused.
 */
export function vercelInvocation(args, platform = process.platform) {
  if (platform !== 'win32') return { command: 'vercel', args, shell: false };
  const unsafe = args.find(arg => !/^[\w.=/-]+$/.test(arg));
  if (unsafe !== undefined) throw new Error(`Refusing to pass ${JSON.stringify(unsafe)} through a shell.`);
  return { command: ['vercel.cmd', ...args].join(' '), args: [], shell: true };
}

/** True when the folder is inside a Git working tree, where linking could connect the repository. */
export function insideGitCheckout(directory) {
  const result = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: directory, encoding: 'utf8' });
  return result.status === 0 && result.stdout.trim() === 'true';
}

/** Copies the export into an empty staging folder, leaving out every hidden top-level entry. */
export function stageExport(out, staging) {
  if (readdirSync(staging).length > 0) throw new Error(`Staging folder is not empty: ${staging}`);
  for (const name of readdirSync(out)) {
    if (name.startsWith('.')) continue;
    cpSync(join(out, name), join(staging, name), { recursive: true });
  }
}

function run(args, cwd) {
  const { command, args: argv, shell } = vercelInvocation(args);
  const result = spawnSync(command, argv, { cwd, stdio: 'inherit', shell });
  if (result.error) throw new Error(`Could not start the Vercel CLI: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`The Vercel CLI exited with ${result.status}.`);
}

function main() {
  const out = fileURLToPath(new URL('../out/', import.meta.url));
  if (!existsSync(join(out, 'index.html'))) {
    console.error('apps/showcase/out/ has no index.html. Run `npm run showcase` first.');
    process.exit(1);
  }
  // Checked before anything reaches Vercel, so a refused publish links and uploads nothing.
  const source = gitSource(out);
  const blockers = publishBlockers(source);
  if (blockers.length > 0) {
    console.error(`Refusing to publish:\n${blockers.map(reason => `  - ${reason}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`Source: ${source.branch} @ ${source.commit}`);

  const staging = mkdtempSync(join(tmpdir(), 'axweft-showcase-publish-'));
  try {
    if (insideGitCheckout(staging)) {
      throw new Error(`the staging folder ${staging} is inside a Git checkout, so linking it could connect the repository.`);
    }
    stageExport(out, staging);
    console.log(`Staged out/ in ${basename(staging)}, outside the repository.`);
    run(['link', '--yes', '--project', PROJECT], staging);
    const { removed, unexpected } = cleanExport(staging);
    if (removed.length > 0) console.log(`Removed before upload: ${removed.join(', ')}`);
    if (unexpected.length > 0) throw new Error(`unexpected hidden files after linking: ${unexpected.join(', ')}`);
    run(deployArgs(source), staging);
  } catch (error) {
    console.error(`Refusing to publish: ${error.message}`);
    process.exitCode = 1;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
