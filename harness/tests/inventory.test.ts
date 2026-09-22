import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  discoverInventory, DISCOVERABLE_PATHS, INVENTORY_AREAS, isDiscoverablePath,
  type InventoryArea, type ProjectInventory,
} from '../index.js';

/**
 * Discovery runs against somebody else's repository, usually before they have read
 * a line of AX's source. So these tests care less about what it finds than about
 * what it refuses to touch: no recursion, no source files, and nothing that could
 * put a secret into a report or a generated document.
 *
 * The second concern is honesty. A bounded lookup cannot establish that an area is
 * absent, so an area with no signal has to say unknown and say where it looked.
 */

async function project(
  t: { after(fn: () => unknown): void },
  files: Record<string, string>,
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'ax-inventory-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) {
    const target = join(root, name);
    await mkdir(join(target, '..'), { recursive: true });
    await writeFile(target, body);
  }
  return root;
}

function area(inventory: ProjectInventory, id: string): InventoryArea {
  const found = inventory.areas.find(entry => entry.id === id);
  assert.ok(found, `expected an inventory area for ${id}`);
  return found;
}

/** Every path any finding cites, which is what ends up in a report or a starter. */
function citedPaths(inventory: ProjectInventory): string[] {
  return inventory.areas.flatMap(entry => entry.findings.flatMap(finding => finding.paths));
}

const SPRING_POM = `<project>
  <modelVersion>4.0.0</modelVersion>
  <dependencies>
    <dependency><artifactId>spring-boot-starter-web</artifactId></dependency>
    <dependency><artifactId>spring-boot-starter-data-jpa</artifactId></dependency>
    <dependency><artifactId>postgresql</artifactId></dependency>
  </dependencies>
  <build><plugins>
    <plugin><artifactId>maven-failsafe-plugin</artifactId></plugin>
  </plugins></build>
</project>
`;

test('every area is reported, and one with no signal says unknown and where it looked', async t => {
  const root = await project(t, { 'notes.txt': 'nothing a signal matches\n' });
  const inventory = await discoverInventory(root);

  assert.deepEqual(inventory.areas.map(entry => entry.id), [...INVENTORY_AREAS]);
  for (const entry of inventory.areas) {
    assert.equal(entry.status, 'unknown', `${entry.id} should be unknown in an empty project`);
    assert.ok(entry.looked.length > 0, `${entry.id} must say what it looked for`);
    assert.deepEqual(entry.findings, []);
    // The part that makes an unknown checkable rather than a shrug.
    assert.ok(entry.asks.length > 0, `${entry.id} must name what a person has to answer`);
  }
  assert.deepEqual(inventory.scopes, ['.']);
});

test('a Spring project is inventoried from its manifest and its directories', async t => {
  const root = await project(t, {
    'pom.xml': SPRING_POM,
    'src/main/java/App.java': 'class App {}\n',
    'src/test/java/AppTest.java': 'class AppTest {}\n',
    'src/main/resources/application.yml': 'server: {}\n',
    'src/main/resources/db/migration/V1__init.sql': 'create table t (id int);\n',
    'Dockerfile': 'FROM eclipse-temurin:21\n',
    '.github/workflows/ci.yml': 'name: ci\n',
  });
  const inventory = await discoverInventory(root);

  const backend = area(inventory, 'backend');
  assert.equal(backend.status, 'found');
  assert.ok(backend.findings.some(finding => finding.paths.includes('src/main/java/')));
  assert.ok(backend.findings.some(finding => finding.summary.includes('spring-boot-starter-web')));

  const database = area(inventory, 'database');
  assert.equal(database.status, 'found');
  assert.ok(database.findings.some(
    finding => finding.paths.includes('src/main/resources/db/migration/'),
  ));
  assert.ok(database.findings.some(finding => finding.summary.includes('data-jpa')));

  const testing = area(inventory, 'testing');
  assert.ok(testing.findings.some(finding => finding.summary.includes('failsafe')));

  const operations = area(inventory, 'operations');
  assert.ok(operations.findings.some(finding => finding.paths.includes('Dockerfile')));
  assert.ok(operations.findings.some(finding => finding.paths.includes('.github/workflows/')));

  // The area no file layout can answer stays unanswered, rather than being inferred.
  assert.equal(area(inventory, 'domain').status, 'unknown');
});

test('discovery does not recurse: a signal buried in the tree is not found', async t => {
  /*
   * The bound that matters most. A recursive scan of somebody's repository would be
   * slow, would read files nobody agreed to, and would make the command unsafe to
   * run on a checkout you have not inspected. A Next.js config four directories down
   * is exactly the kind of thing a walk would reach and a lookup must not.
   */
  const root = await project(t, {
    'vendor/bundled/example/next.config.ts': 'export default {};\n',
    'vendor/bundled/example/app/page.tsx': 'export default function Page() {}\n',
    'deep/one/two/three/package.json': JSON.stringify({ dependencies: { next: '16.3.4' } }),
  });
  const inventory = await discoverInventory(root);

  assert.equal(area(inventory, 'frontend').status, 'unknown');
  assert.equal(citedPaths(inventory).length, 0, 'nothing below the searched roots may be cited');
});

test('a build root under a container directory is searched; a plain directory is not', async t => {
  const root = await project(t, {
    'package.json': JSON.stringify({ name: 'mono', private: true, workspaces: ['apps/*'] }),
    'apps/web/package.json': JSON.stringify({ dependencies: { next: '16.3.4', react: '19.3.0' } }),
    'apps/web/next.config.ts': 'export default {};\n',
    // No manifest, so this is not a build root and is never searched.
    'apps/notes/next.config.ts': 'export default {};\n',
    'apps/notes/app/page.tsx': 'export default function Page() {}\n',
  });
  const inventory = await discoverInventory(root);

  assert.deepEqual(inventory.scopes, ['.', 'apps/web']);
  const frontend = area(inventory, 'frontend');
  assert.equal(frontend.status, 'found');
  assert.ok(frontend.findings.some(finding => finding.paths.includes('apps/web/next.config.ts')));
  assert.equal(
    citedPaths(inventory).some(path => path.startsWith('apps/notes/')),
    false,
    'a directory with no build manifest is not a build root and is not searched',
  );

  // The monorepo shape itself is evidence, and is reported as architecture.
  assert.ok(area(inventory, 'architecture').findings.some(
    finding => finding.summary.includes('workspaces'),
  ));
});

test('one observation made in several build roots is one finding with several paths', async t => {
  const root = await project(t, {
    'package.json': JSON.stringify({ name: 'mono', private: true, workspaces: ['packages/*'] }),
    'packages/one/package.json': JSON.stringify({ scripts: { test: 'node --test' } }),
    'packages/two/package.json': JSON.stringify({ scripts: { test: 'node --test' } }),
  });
  const inventory = await discoverInventory(root);

  const script = area(inventory, 'testing').findings.filter(
    finding => finding.summary.includes('"test" script'),
  );
  assert.equal(script.length, 1, 'the same observation must not be repeated per build root');
  assert.deepEqual(script[0]?.paths, ['packages/one/package.json', 'packages/two/package.json']);
});

test('a symlink out of the project root is treated as absent, not reported', async t => {
  /*
   * `isDiscoverablePath` refuses traversal textually, and a symlink walks straight
   * past that. A path that escaped this way would be printed by the doctor and
   * written into a generated context document as though it belonged to the
   * repository being adopted.
   */
  const base = await mkdtemp(join(tmpdir(), 'ax-inventory-link-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'project');
  const outside = join(base, 'other-project');
  await mkdir(join(outside, 'app'), { recursive: true });
  await mkdir(root, { recursive: true });
  await writeFile(join(outside, 'package.json'), JSON.stringify({ dependencies: { next: '16.3.4' } }));
  await writeFile(join(root, 'README.md'), '# Project\n');

  const { symlink } = await import('node:fs/promises');
  const kind = process.platform === 'win32' ? 'junction' : 'dir';
  try {
    await symlink(join(outside, 'app'), join(root, 'app'), kind);
    await symlink(outside, join(root, 'packages'), kind);
  } catch {
    // Unprivileged Windows cannot create links; the guarantee is unchanged either way.
    return;
  }

  const inventory = await discoverInventory(root);
  assert.equal(
    citedPaths(inventory).some(path => path.startsWith('app')),
    false,
    'a directory resolving outside the root must not be cited',
  );
  assert.equal(area(inventory, 'frontend').status, 'unknown');
  // Nor may a linked build root smuggle another repository's manifest into scope.
  assert.deepEqual(inventory.scopes, ['.']);
  // Something inside the root is still found, so nothing was suppressed wholesale.
  assert.ok(area(inventory, 'architecture').findings.some(
    finding => finding.paths.includes('README.md'),
  ));
});

test('a container is sorted before it is capped, and a cap that bites is reported', async t => {
  /*
   * Capping in readdir order would make which children are searched depend on how a
   * directory happens to be laid out, and a build root dropped that way would leave
   * an area reported as unknown with nothing saying the search was cut short — the
   * silent absence claim this module exists to avoid.
   */
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'mono', private: true, workspaces: ['packages/*'] }),
  };
  // Ten manifest-bearing build roots, which is more than the cap allows.
  for (let index = 0; index < 10; index += 1) {
    files[`packages/pkg-${String(index).padStart(2, '0')}/package.json`] = '{"name":"x"}';
  }
  const root = await project(t, files);
  const inventory = await discoverInventory(root);

  assert.equal(inventory.truncated, true, 'a cap that bites must be reported, never silent');
  assert.equal(inventory.scopes.length, 9, 'the root plus the capped build roots');
  // Deterministic: the first eight by name, not by filesystem order.
  assert.deepEqual(inventory.scopes.slice(1), [
    'packages/pkg-00', 'packages/pkg-01', 'packages/pkg-02', 'packages/pkg-03',
    'packages/pkg-04', 'packages/pkg-05', 'packages/pkg-06', 'packages/pkg-07',
  ]);
});

test('a workspaces field declaring nothing is not evidence of a monorepo', async t => {
  const empty = await project(t, {
    // The Yarn spelling, declaring zero workspaces. Presence is not the question.
    'package.json': JSON.stringify({ name: 'single', workspaces: { packages: [] } }),
  });
  assert.equal(
    (await discoverInventory(empty)).areas
      .find(entry => entry.id === 'architecture')?.findings
      .some(finding => finding.summary.includes('workspaces')),
    false,
  );

  const real = await project(t, {
    'package.json': JSON.stringify({ name: 'mono', workspaces: { packages: ['packages/*'] } }),
  });
  assert.ok(area(await discoverInventory(real), 'architecture').findings.some(
    finding => finding.summary.includes('workspaces'),
  ));
});

test('environment and credential files are never looked for and never reported', async t => {
  /*
   * Two halves of the same guarantee. The table cannot name a secret — checked
   * against the guard directly, so a future entry is caught here rather than in
   * somebody's report — and a repository full of secrets produces an inventory that
   * mentions none of them.
   */
  for (const path of DISCOVERABLE_PATHS) {
    assert.ok(isDiscoverablePath(path), `the signal table may not contain ${path}`);
  }

  const root = await project(t, {
    '.env': 'DATABASE_URL=postgres://user:hunter2@localhost/app\n',
    '.env.local': 'API_KEY=sk-live-do-not-read-this\n',
    '.env.production': 'SECRET=nope\n',
    'credentials.json': '{"private_key":"-----BEGIN PRIVATE KEY-----"}\n',
    'server.key': 'key material\n',
    'secrets/token.txt': 'token\n',
    'package.json': JSON.stringify({ dependencies: { next: '16.3.4' } }),
  });
  const inventory = await discoverInventory(root);

  const cited = citedPaths(inventory).join('\n');
  const looked = inventory.areas.flatMap(entry => entry.looked).join('\n');
  for (const secret of ['.env', 'credentials', 'server.key', 'secrets/']) {
    assert.doesNotMatch(cited, new RegExp(secret.replace('.', '\\.')), `${secret} must not be cited`);
    assert.doesNotMatch(looked, new RegExp(secret.replace('.', '\\.')), `${secret} must not be looked for`);
  }
  // Nothing was suppressed by accident: the manifest beside them was still read.
  assert.equal(area(inventory, 'frontend').status, 'found');
});

test('the path guard refuses traversal, absolute paths, and secret names', () => {
  assert.equal(isDiscoverablePath('src/main/java'), true);
  assert.equal(isDiscoverablePath('apps/web/src/main/resources/db/migration'), true);
  assert.equal(isDiscoverablePath('../outside'), false);
  assert.equal(isDiscoverablePath('a/../../b'), false);
  assert.equal(isDiscoverablePath('/etc/passwd'), false);
  assert.equal(isDiscoverablePath('C:/Windows'), false);
  assert.equal(isDiscoverablePath('src\\main'), false);
  assert.equal(isDiscoverablePath('.env'), false);
  assert.equal(isDiscoverablePath('config/.env.local'), false);
  assert.equal(isDiscoverablePath('certs/server.pem'), false);
  assert.equal(isDiscoverablePath('secrets'), false);
  assert.equal(isDiscoverablePath('a/b/c/d/e/f/g/h'), false, 'depth is bounded');
});

test('an oversized or unparseable manifest yields no signal rather than an error', async t => {
  const root = await project(t, {
    // Not JSON, so nothing can be read out of it and nothing may be invented.
    'package.json': 'this is not json at all\n',
    'pom.xml': `<project>${'<!-- padding -->'.repeat(70_000)}</project>\n`,
  });
  const inventory = await discoverInventory(root);

  assert.equal(area(inventory, 'backend').status, 'unknown');
  assert.equal(area(inventory, 'testing').status, 'unknown');
});

test('discovery runs nothing, whatever the project would like it to run', async t => {
  /*
   * `ax init` must be safe against a repository nobody has read. A build file that
   * would write a file if it were ever executed proves the difference between
   * searching one as text and interpreting it.
   */
  const root = await project(t, {
    'build.gradle': `new File("executed.txt").text = "ran"\ndependencies { implementation "org.postgresql:postgresql" }\n`,
    'package.json': JSON.stringify({ scripts: { test: 'node -e "require(\'fs\').writeFileSync(\'executed.txt\',\'ran\')"' } }),
  });
  const inventory = await discoverInventory(root);

  // The text was searched, so the evidence is there.
  assert.ok(area(inventory, 'database').findings.some(finding => finding.summary.includes('PostgreSQL')));
  const { access } = await import('node:fs/promises');
  await assert.rejects(access(join(root, 'executed.txt')), 'nothing may have been executed');
});
