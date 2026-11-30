import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/*
 * The exported site in out/ is what gets published, so it is scanned as published:
 * no hidden files, no source maps, no environment files, and no text that looks like a
 * local path, a credential, a private network address or an e-mail address. Runs after
 * a build; without out/ it is skipped and says so.
 */
const out = fileURLToPath(new URL('../out/', import.meta.url));

async function files(directory: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...await files(path));
    else found.push(path);
  }
  return found;
}

const TEXT = new Set(['.html', '.js', '.css', '.txt', '.json', '.xml', '.svg', '.map', '']);
const FORBIDDEN: [string, RegExp][] = [
  ['a home directory path', /(?:\/Users\/[A-Za-z]|\/home\/[a-z]|[A-Z]:\\\\?Users\\\\?)/],
  ['a temporary directory path', /\/private\/(?:tmp|var)\/|\/var\/folders\//],
  ['a GitHub token', /\bgh[opsu]_[A-Za-z0-9]{20,}/],
  ['an API key', /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/],
  ['a Vercel or OIDC token', /VERCEL_(?:OIDC_)?TOKEN|vercel_[A-Za-z0-9]{24,}/i],
  ['the workbench secret', /AX_WORKBENCH_TOKEN\s*=/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a private network address', /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/],
  ['an e-mail address', /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.(?:com|kr|net|org|io|dev|site)\b/],
];

test('the export holds only website files, with nothing private in them', async t => {
  if (!existsSync(join(out, 'index.html'))) {
    t.skip('apps/showcase/out/ is not built; run `npm run showcase` first');
    return;
  }
  const all = await files(out);
  const published = all.filter(file => !relative(out, file).startsWith('.vercel/'));
  assert.ok(published.length > 40, `expected the whole site, found ${published.length} files`);
  let bytes = 0;
  for (const file of published) {
    const name = relative(out, file);
    bytes += (await stat(file)).size;
    assert.ok(!name.split('/').some(part => part.startsWith('.')), `${name} is a hidden file`);
    assert.notEqual(extname(name), '.map', `${name} is a source map`);
    if (!TEXT.has(extname(name))) continue;
    const text = await readFile(file, 'utf8');
    for (const [what, pattern] of FORBIDDEN) {
      const match = text.match(pattern);
      assert.equal(match, null, `${name} contains ${what}: ${match?.[0]}`);
    }
  }
  assert.ok(bytes < 16 * 1024 * 1024, `the export is ${bytes} bytes`);
});
