import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

/**
 * What the CLI is allowed to depend on.
 *
 * The CLI is a consumer of the harness, not a second copy of it. If it starts
 * reaching past the package's public exports into `@ax-harness/core/core/...`, the
 * package boundary stops meaning anything and the exports stop being a contract
 * anybody has to keep.
 */

const packageRoot = fileURLToPath(new URL('../', import.meta.url));

async function sources(directory: string): Promise<string[]> {
  const found: string[] = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    if (item.isDirectory()) found.push(...await sources(path));
    else if (item.name.endsWith('.ts')) found.push(path);
  }
  return found;
}

function importsOf(code: string): string[] {
  const specifiers: string[] = [];
  for (const match of code.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
    if (match[1]) specifiers.push(match[1]);
  }
  return specifiers;
}

test('the CLI imports only node builtins, the harness package, and itself', async () => {
  const files = await sources(join(packageRoot, 'src'));
  assert.ok(files.length > 0, 'expected CLI modules to check');

  for (const file of files) {
    for (const specifier of importsOf(await readFile(file, 'utf8'))) {
      const allowed = specifier.startsWith('node:')
        || specifier.startsWith('.')
        || specifier === '@ax-harness/core';
      assert.ok(
        allowed,
        `${relative(packageRoot, file)} imports ${specifier}; the CLI takes no dependency the harness does not`,
      );
    }
  }
});

test('the CLI reaches the harness through its exports, never past them', async () => {
  const files = await sources(join(packageRoot, 'src'));
  for (const file of files) {
    for (const specifier of importsOf(await readFile(file, 'utf8'))) {
      assert.equal(
        specifier.startsWith('@ax-harness/core/'),
        false,
        `${relative(packageRoot, file)} imports ${specifier}; use the package's public exports`,
      );
    }
  }
});

test('the executable declares a shebang, because npm link makes it one', async () => {
  const entry = await readFile(join(packageRoot, 'src', 'index.ts'), 'utf8');
  // A Windows checkout with core.autocrlf=true holds this source with CRLF. That is
  // harmless: `bin` points at the compiled file, and tsc emits LF, so the shebang
  // `npm link` relies on never carries a carriage return.
  assert.match(entry, /^#!\/usr\/bin\/env node\r?\n/);
});

test('the published surface is the build output, not the sources', async () => {
  const manifest = JSON.parse(
    await readFile(join(packageRoot, 'package.json'), 'utf8'),
  ) as { bin?: Record<string, string>; files?: string[] };

  // `dist` is gitignored, so npm would fall back to .gitignore and publish the
  // sources while omitting the one directory `bin` points at.
  assert.ok(manifest.files?.includes('dist'), 'files must name dist explicitly');
  assert.equal(manifest.bin?.['ax'], './dist/index.js');
  assert.equal(manifest.files?.includes('tests'), false, 'tests and fixtures do not ship');
});
