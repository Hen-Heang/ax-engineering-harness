import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { cleanExport } from '../scripts/publish.mjs';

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
