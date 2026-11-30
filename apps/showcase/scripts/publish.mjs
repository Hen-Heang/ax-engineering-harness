// Publishes the static showcase: uploads apps/showcase/out/ to the Vercel project
// `axweft-showcase` as a production deployment. Nothing builds the repository remotely.
//
//   npm run showcase            # build first
//   npm run showcase:publish    # then publish (a deployment: needs explicit approval)
//
// Needs the Vercel CLI on PATH, signed in to the account that owns the project.
//
// `vercel link` writes a `.env.local` holding a Vercel token, and a `.gitignore`, into the
// folder it links. That folder is the website, so both are removed before every upload,
// and the upload is refused if any other hidden file is left (only `.vercel/` may stay;
// Vercel never uploads it).
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PROJECT = 'axweft-showcase';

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

function run(args, cwd) {
  const result = spawnSync('vercel', args, { cwd, stdio: 'inherit' });
  if (result.error) throw new Error(`Could not start the Vercel CLI: ${result.error.message}`);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function main() {
  const out = fileURLToPath(new URL('../out/', import.meta.url));
  if (!existsSync(join(out, 'index.html'))) {
    console.error('apps/showcase/out/ has no index.html. Run `npm run showcase` first.');
    process.exit(1);
  }
  if (!existsSync(join(out, '.vercel', 'project.json'))) run(['link', '--yes', '--project', PROJECT], out);
  const { removed, unexpected } = cleanExport(out);
  if (removed.length > 0) console.log(`Removed before upload: ${removed.join(', ')}`);
  if (unexpected.length > 0) {
    console.error(`Refusing to publish: unexpected hidden files in out/: ${unexpected.join(', ')}`);
    process.exit(1);
  }
  run(['deploy', '--prod', '--yes'], out);
  cleanExport(out);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
