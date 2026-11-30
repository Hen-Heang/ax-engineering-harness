import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = join(appRoot, '..', '..');

async function sources(directory: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await sources(path)));
    else if (/\.(ts|tsx|mjs)$/.test(entry.name)) found.push(path);
  }
  return found;
}

function importsOf(text: string): string[] {
  return [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(match => match[1]!);
}

test('client components never import server modules or Node built-ins', async () => {
  const files = [...(await sources(join(appRoot, 'components'))), ...(await sources(join(appRoot, 'app'))), ...(await sources(join(appRoot, 'lib', 'client')))];
  let clients = 0;
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    if (!/^\s*['"]use client['"]/.test(text)) continue;
    clients += 1;
    for (const specifier of importsOf(text)) {
      const name = relative(appRoot, file);
      assert.ok(!specifier.includes('lib/server'), `${name} imports ${specifier}`);
      assert.ok(!specifier.startsWith('node:'), `${name} imports ${specifier}`);
      if (specifier === '@ax-harness/core') {
        assert.match(text, /import type [^;]+ from '@ax-harness\/core'/, `${name} may import only types from core`);
      }
    }
  }
  assert.ok(clients >= 3, 'the client components were found');
});

test('the public console does not import the workbench', async () => {
  const web = join(repoRoot, 'apps', 'web');
  for (const folder of ['app', 'components', 'lib']) {
    for (const file of await sources(join(web, folder))) {
      for (const specifier of importsOf(await readFile(file, 'utf8'))) {
        assert.ok(!specifier.includes('workbench'), `${relative(web, file)} imports ${specifier}`);
      }
    }
  }
});

test('the workbench is local only: no deployment configuration, loopback launcher', async () => {
  for (const file of ['vercel.json', '.vercel', 'Dockerfile']) {
    assert.equal(existsSync(join(appRoot, file)), false, `${file} must not exist`);
  }
  const manifest = JSON.parse(await readFile(join(appRoot, 'package.json'), 'utf8')) as { private?: boolean; scripts: Record<string, string> };
  assert.equal(manifest.private, true);
  assert.equal(manifest.scripts['vercel-build'], undefined);
  for (const script of ['dev', 'start']) assert.match(manifest.scripts[script]!, /scripts\/launch\.mjs/);

  const launcher = await readFile(join(appRoot, 'scripts', 'launch.mjs'), 'utf8');
  assert.match(launcher, /'--hostname', '127\.0\.0\.1'/);
  assert.doesNotMatch(launcher, /0\.0\.0\.0/);
});

test('the proxy gates every route except static assets', async () => {
  const proxy = await readFile(join(appRoot, 'proxy.ts'), 'utf8');
  assert.match(proxy, /matcher: \['\/\(\(\?!_next\/static\|_next\/image\|favicon\.ico\)\.\*\)'\]/);
});

test('every route handler and page that reads records checks access itself', async () => {
  for (const file of await sources(join(appRoot, 'app'))) {
    const text = await readFile(file, 'utf8');
    if (!text.includes('store()')) continue;
    const name = relative(appRoot, file);
    if (name.endsWith('route.ts')) {
      const handlers = [...text.matchAll(/export async function (GET|POST|PATCH|PUT|DELETE)\b/g)].length;
      const guards = [...text.matchAll(/const denied = refused\(request\);/g)].length;
      assert.equal(guards, handlers, `${name}: each handler must call refused()`);
    } else {
      assert.match(text, /await pageAccess\(\)/, `${name} must call pageAccess()`);
    }
  }
});


test('engineering reference pages use the local access guard and no direct filesystem or execution APIs', async () => {
  const root = join(appRoot, 'app', 'engineering');
  const pages = (await sources(root)).filter(file => file.endsWith('page.tsx'));
  assert.ok(pages.length >= 15, 'all migrated reference pages are present');
  for (const file of pages) {
    const source = await readFile(file, 'utf8');
    assert.match(source, /await pageAccess\(\)/, relative(appRoot, file));
    assert.doesNotMatch(source, /\b(?:store|sessions)\s*\(/, relative(appRoot, file));
    for (const name of importsOf(source)) {
      assert.ok(!name.startsWith('node:'), `${file} imports ${name}`);
    }
  }
});
