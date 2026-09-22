import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { inspectClaudeMcp, parseProject, type McpInspection, type ProjectConfig } from '../index.js';

/**
 * Reading one client's MCP configuration beside the project declaration.
 *
 * The finding this exists for is the disagreement: a database server configured in
 * a repository whose declaration switches database access off. Everything else here
 * guards the two ways that finding could be wrong — by inventing a database server
 * from a name nobody bound, and by carrying a credential out of a file that has one.
 */

const BINDING = `
    mcp:
      - server: local-postgres
        target: local-dev
        tools:
          - { name: list_tables, operation: metadata_read, arguments: [schema] }`;

function project(options: { enabled?: boolean; mcp?: string } = {}): ProjectConfig {
  const parsed = parseProject(`schemaVersion: 1
project:
  name: mcp-fixture
  mode: single-repo
  profile: harness-tooling
context: {}
commands: {}
tools:
  codebase: { enabled: true }
  docs: { enabled: true }
  github: { enabled: true }
  database:
    enabled: ${options.enabled ?? false}
    mode: metadata-only
    targets:
      - { id: local-dev, environment: local, disposable: true }${options.mcp ?? BINDING}
permissions:
  direct_main_push: false
  force_push: false
  production_deploy: false
  database_write: false
  secrets_access: false
quality:
  build: true
  lint: false
  typecheck: false
  tests: true
  integration_tests: false
  security: false
  review: true
  eval: false
  human_approval: true
limits:
  max_retries: 2
  max_duration_seconds: 60
`);
  if (!parsed.valid) throw new Error(`invalid fixture: ${JSON.stringify(parsed.issues)}`);
  return parsed.config;
}

async function repository(t: { after(fn: () => unknown): void }): Promise<string> {
  const base = await mkdtemp(join(tmpdir(), 'ax-mcp-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  return base;
}

/**
 * A realistic `.mcp.json`, credential and all.
 *
 * The secret is the point of the fixture: a real one carries exactly this, and the
 * test below asserts that none of it reaches the inspection.
 */
const SECRET = 'postgresql://ax:hunter2@localhost:5432/shop';

async function configure(root: string, servers: string[], settings?: Record<string, unknown>): Promise<void> {
  await writeFile(join(root, '.mcp.json'), JSON.stringify({
    mcpServers: Object.fromEntries(servers.map(server => [server, {
      command: 'npx',
      args: ['-y', '@example/mcp-postgres', SECRET],
      env: { DATABASE_URL: SECRET, PGPASSWORD: 'hunter2' },
    }])),
  }, null, 2));
  if (settings) {
    await mkdir(join(root, '.claude'), { recursive: true });
    await writeFile(join(root, '.claude', 'settings.json'), JSON.stringify(settings, null, 2));
  }
}

const kinds = (inspection: McpInspection) => inspection.findings.map(finding => finding.kind);

test('a repository with no MCP configuration reports nothing to resolve', async t => {
  const root = await repository(t);
  const inspection = await inspectClaudeMcp(root, project({ mcp: '' }));
  assert.deepEqual(inspection.sources, []);
  assert.deepEqual(inspection.servers, []);
  assert.deepEqual(inspection.findings, []);
  assert.equal(inspection.mismatch, false);
});

test('a bound database server configured while the project disables the tool is a mismatch', async t => {
  const root = await repository(t);
  await configure(root, ['local-postgres'], { enabledMcpjsonServers: ['local-postgres'] });

  const inspection = await inspectClaudeMcp(root, project({ enabled: false }));
  assert.equal(inspection.mismatch, true);
  assert.deepEqual(kinds(inspection), ['configured-while-disabled']);
  assert.equal(inspection.servers[0]?.state, 'enabled');
  assert.equal(inspection.servers[0]?.declared, true);
});

test('a server still awaiting approval is a mismatch too, because approval is one click', async t => {
  const root = await repository(t);
  await configure(root, ['local-postgres']);

  const inspection = await inspectClaudeMcp(root, project({ enabled: false }));
  assert.equal(inspection.servers[0]?.state, 'unapproved');
  assert.equal(inspection.mismatch, true);
  assert.deepEqual(kinds(inspection), ['configured-while-disabled']);
});

test('a blanket approval is read as the approval it is', async t => {
  const root = await repository(t);
  await configure(root, ['local-postgres'], { enableAllProjectMcpServers: true });

  const inspection = await inspectClaudeMcp(root, project({ enabled: false }));
  assert.equal(inspection.servers[0]?.state, 'enabled');
  assert.equal(inspection.mismatch, true);
});

test('a server the client disables is not reported as a disagreement', async t => {
  const root = await repository(t);
  await configure(root, ['local-postgres'], { disabledMcpjsonServers: ['local-postgres'] });

  const inspection = await inspectClaudeMcp(root, project({ enabled: false }));
  assert.equal(inspection.servers[0]?.state, 'disabled');
  assert.equal(inspection.mismatch, false);
  assert.deepEqual(kinds(inspection), []);
});

test('a server switched off locally and on for everybody else is still reported', async t => {
  const root = await repository(t);
  await configure(root, ['local-postgres'], { enabledMcpjsonServers: ['local-postgres'] });
  await writeFile(
    join(root, '.claude', 'settings.local.json'),
    JSON.stringify({ disabledMcpjsonServers: ['local-postgres'] }),
  );

  /*
   * This machine would not start it, and a teammate with no local settings file
   * would. A report that stays quiet about that is the failure worth avoiding.
   */
  const inspection = await inspectClaudeMcp(root, project({ enabled: false }));
  assert.equal(inspection.servers[0]?.state, 'enabled');
  assert.equal(inspection.mismatch, true);
});

test('the same configuration with the tool deliberately enabled is an observation, not a fault', async t => {
  const root = await repository(t);
  await configure(root, ['local-postgres'], { enabledMcpjsonServers: ['local-postgres'] });

  const inspection = await inspectClaudeMcp(root, project({ enabled: true }));
  assert.equal(inspection.mismatch, false);
  assert.deepEqual(kinds(inspection), ['configured-and-permitted']);
  // What is enforced and what is not must be stated where the finding is read.
  assert.match(inspection.findings[0]?.message ?? '', /Planned/);
});

test('a server nobody bound is reported unclassified rather than guessed at', async t => {
  const root = await repository(t);
  await configure(root, ['some-other-server'], { enabledMcpjsonServers: ['some-other-server'] });

  const inspection = await inspectClaudeMcp(root, project({ enabled: false }));
  assert.deepEqual(kinds(inspection), ['unreviewed-server', 'declared-not-configured']);
  assert.equal(inspection.mismatch, false);
  assert.match(inspection.findings[0]?.message ?? '', /cannot tell/);
});

test('a binding for a server this repository does not configure matches nothing', async t => {
  const root = await repository(t);
  await configure(root, []);

  const inspection = await inspectClaudeMcp(root, project({ enabled: false }));
  assert.deepEqual(kinds(inspection), ['declared-not-configured']);
  assert.equal(inspection.mismatch, false);
});

test('unreadable or malformed configuration yields no server and no invented finding', async t => {
  const root = await repository(t);
  await writeFile(join(root, '.mcp.json'), '{ this is not json');
  await mkdir(join(root, '.claude'), { recursive: true });
  await writeFile(join(root, '.claude', 'settings.json'), '[]');

  const inspection = await inspectClaudeMcp(root, project({ enabled: false }));
  assert.deepEqual(inspection.servers, []);
  assert.deepEqual(kinds(inspection), ['declared-not-configured']);
  assert.equal(inspection.mismatch, false);
});

test('nothing but a server name leaves the inspection', async t => {
  const root = await repository(t);
  await configure(root, ['local-postgres'], { enabledMcpjsonServers: ['local-postgres'] });

  const inspection = await inspectClaudeMcp(root, project({ enabled: false }));
  const rendered = JSON.stringify(inspection);
  for (const secret of [SECRET, 'hunter2', 'DATABASE_URL', 'PGPASSWORD', '@example/mcp-postgres', 'npx']) {
    assert.equal(rendered.includes(secret), false, `the inspection carries ${secret}`);
  }
});

test('local settings are honoured alongside the shared ones', async t => {
  const root = await repository(t);
  await configure(root, ['local-postgres'], { disabledMcpjsonServers: [] });
  await writeFile(
    join(root, '.claude', 'settings.local.json'),
    JSON.stringify({ enabledMcpjsonServers: ['local-postgres'] }),
  );

  const inspection = await inspectClaudeMcp(root, project({ enabled: false }));
  assert.equal(inspection.servers[0]?.state, 'enabled');
  assert.equal(inspection.sources.some(source => source.endsWith('settings.local.json')), true);
});
