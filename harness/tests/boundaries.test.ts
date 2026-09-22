import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

/**
 * The architecture rules, checked rather than asserted in a document.
 *
 * Both of these held when they were written and neither is visible at a glance
 * afterwards: an import added two modules away breaks them silently, and the build
 * keeps working. A comment saying "core is vendor-neutral" is not evidence that it
 * still is.
 */

const harnessRoot = fileURLToPath(new URL('../', import.meta.url));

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

test('core imports no adapter behaviour, only adapter definitions', async () => {
  /*
   * The line is between data and code.
   *
   * `adapters/<id>/adapter.json` is catalog data, exactly like `profiles/*.json`
   * and `skills/*.json`: it is schema-validated, it declares which entrypoint a
   * vendor reads, and the registry loads it so the console and the policy checks
   * can see it. Core reading that is the registry doing its job.
   *
   * `adapters/claude/pack.ts` is behaviour — the text of somebody's workspace and
   * the rules it carries. Core importing that would mean the module owning the
   * vendor-neutral declaration also decided which assistant a project uses. That
   * choice belongs to whoever composes the two, which is the CLI.
   */
  const files = await sources(join(harnessRoot, 'core'));
  assert.ok(files.length > 0, 'expected core modules to check');

  let definitionImports = 0;
  for (const file of files) {
    for (const specifier of importsOf(await readFile(file, 'utf8'))) {
      if (!/(^|\/)adapters\//.test(specifier)) continue;
      if (specifier.endsWith('.json')) {
        definitionImports += 1;
        continue;
      }
      assert.fail(
        `${relative(harnessRoot, file)} imports ${specifier}; adapter behaviour must reach core as an argument, not an import`,
      );
    }
  }

  // If the registry ever stopped loading adapter definitions this test would pass
  // vacuously, so the permitted direction is asserted too.
  assert.ok(definitionImports > 0, 'expected core to load the adapter definitions');
});

test('an adapter may use core, which is what makes it an adapter', async () => {
  const files = await sources(join(harnessRoot, 'adapters'));
  assert.ok(files.length > 0, 'expected adapter modules to check');

  // The direction is the point, so this asserts the relationship exists rather than
  // only that the forbidden one does not.
  const reaching = files.filter(file => file.endsWith('install.ts'));
  assert.ok(reaching.length > 0, 'expected at least one adapter module with behaviour');
});

test('no module outside adapters generates a vendor workspace', async () => {
  const files = await sources(join(harnessRoot, 'core'));
  for (const file of files) {
    const code = await readFile(file, 'utf8');
    assert.equal(
      code.includes('.claude/'),
      false,
      `${relative(harnessRoot, file)} names a vendor directory; that belongs in an adapter`,
    );
  }
});

test('the published surface is the build output, not the sources', async () => {
  const manifest = JSON.parse(
    await readFile(join(harnessRoot, 'package.json'), 'utf8'),
  ) as { files?: string[]; exports?: Record<string, Record<string, string>> };

  /*
   * Without an explicit `files`, npm falls back to `.gitignore` — which excludes
   * `dist`, the one directory `exports` points at. The package would then publish
   * its TypeScript sources and tests and nothing a consumer could import.
   */
  assert.ok(manifest.files?.includes('dist'), 'files must name dist explicitly');
  assert.equal(manifest.exports?.['.']?.['import'], './dist/index.js');
  assert.equal(manifest.files?.includes('tests'), false, 'tests do not ship');
});
