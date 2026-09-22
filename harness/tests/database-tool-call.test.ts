import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  decideDatabaseToolCall, parseDatabaseToolCall, parseProject, validateDeclaration,
  type Actor, type DatabaseApproval, type DatabaseToolCallDecision, type ProjectConfig,
} from '../index.js';

/**
 * The boundary a database tool call passes through.
 *
 * The cases that matter here are almost all refusals, because the property under
 * test is that nothing reaches a database by default and nothing reaches one by
 * being shaped unexpectedly. The one permitted case — reading structure through a
 * tool a person declared — exists so the refusals are not trivially true.
 */

const REVIEWER: Actor = { kind: 'agent', role: 'database-reviewer' };

const TARGETS = `
    targets:
      - { id: local-dev, environment: local, disposable: true }
      - { id: primary, environment: production, disposable: false }`;

const BINDING = `
    mcp:
      - server: local-postgres
        target: local-dev
        tools:
          - { name: list_tables, operation: metadata_read, arguments: [schema] }
          - { name: describe_table, operation: metadata_read, arguments: [schema, table] }`;

function declaration(options: { enabled?: boolean; targets?: string; mcp?: string } = {}): string {
  return `schemaVersion: 1
project:
  name: tool-call-fixture
  mode: single-repo
  profile: harness-tooling
context: {}
commands: {}
tools:
  codebase: { enabled: true }
  docs: { enabled: true }
  github: { enabled: true }
  database:
    enabled: ${options.enabled ?? true}
    mode: metadata-only${options.targets ?? TARGETS}${options.mcp ?? ''}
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
`;
}

function project(options: { enabled?: boolean; targets?: string; mcp?: string } = {}): ProjectConfig {
  const parsed = parseProject(declaration({ mcp: BINDING, ...options }));
  if (!parsed.valid) throw new Error(`invalid fixture: ${JSON.stringify(parsed.issues)}`);
  return parsed.config;
}

function decide(
  call: unknown,
  options: { actor?: Actor; config?: ProjectConfig; approval?: DatabaseApproval } = {},
): DatabaseToolCallDecision {
  return decideDatabaseToolCall({
    actor: options.actor ?? REVIEWER,
    call,
    project: options.config ?? project(),
    ...(options.approval === undefined ? {} : { approval: options.approval }),
  });
}

const LIST_TABLES = { server: 'local-postgres', tool: 'list_tables', arguments: { schema: 'public' } };

test('a project that declares no MCP binding can answer no tool call', () => {
  const decision = decide(LIST_TABLES, { config: project({ mcp: '' }) });
  assert.equal(decision.outcome, 'denied');
  assert.equal(decision.refusal, 'no-bindings');
});

test('database access is denied while the tool is switched off, binding or not', () => {
  const decision = decide(LIST_TABLES, { config: project({ enabled: false }) });
  assert.equal(decision.outcome, 'denied');
  // Recognised as a call, then refused by the capability layer rather than by shape.
  assert.equal(decision.refusal, null);
  assert.equal(decision.decision?.outcome, 'denied');
  assert.equal(decision.decision?.reason, 'capability-denied');
});

test('what init generates declares no database tool at all', () => {
  const generated = parseProject(declaration({ enabled: false, targets: '', mcp: '' }));
  assert.ok(generated.valid);
  assert.equal(generated.config.tools.database.enabled, false);
  assert.equal(generated.config.tools.database.mcp, undefined);
  const decision = decide(LIST_TABLES, { config: generated.config });
  assert.equal(decision.outcome, 'denied');
  assert.equal(decision.refusal, 'no-bindings');
});

test('a declared metadata tool is the one thing that gets through', () => {
  const decision = decide(LIST_TABLES);
  assert.equal(decision.outcome, 'allowed');
  assert.equal(decision.decision?.operation, 'metadata_read');
  assert.equal(decision.decision?.capability, 'database_metadata');
  assert.equal(decision.call?.tool, 'list_tables');
});

test('a call naming an undeclared server or tool is denied', () => {
  assert.equal(decide({ ...LIST_TABLES, server: 'other-postgres' }).refusal, 'server-not-declared');
  assert.equal(decide({ ...LIST_TABLES, tool: 'query' }).refusal, 'tool-not-declared');
});

test('an argument the binding does not list is denied, and its value is never read', () => {
  const decision = decide({
    server: 'local-postgres',
    tool: 'list_tables',
    arguments: { schema: 'public', sql: 'select * from customers' },
  });
  assert.equal(decision.outcome, 'denied');
  assert.equal(decision.refusal, 'argument-not-declared');
  // The refusal names the argument; it never quotes, parses or characterises the value.
  assert.match(decision.explanation, /argument sql/);
  assert.equal(decision.explanation.includes('select'), false);
});

test('nothing in the boundary classifies a statement', async () => {
  const source = await readFile(new URL('../core/database/tool-call.ts', import.meta.url), 'utf8');
  const code = source
    .split('\n')
    .filter(line => !line.trimStart().startsWith('*') && !line.trimStart().startsWith('//') && !line.trimStart().startsWith('/*'))
    .join('\n');
  /*
   * A keyword classifier is the thing this milestone refused to build, and refusing
   * it in prose is not the same as not having one. These are the shapes one takes:
   * a regular expression over an argument value, or a comparison against SQL verbs.
   */
  for (const verb of ['select', 'insert', 'update', 'delete', 'drop', 'truncate', 'alter']) {
    assert.equal(
      new RegExp(`['"\`/].*\\b${verb}\\b`, 'i').test(code),
      false,
      `the boundary appears to match on the SQL verb ${verb}`,
    );
  }
  // Values are copied and compared by key; nothing iterates over them.
  assert.equal(/Object\.values\(\s*call\.arguments/.test(code), false);
});

test('a value that is not a tool call is denied rather than coerced', () => {
  for (const malformed of [
    null,
    undefined,
    'list_tables',
    42,
    [],
    ['local-postgres', 'list_tables'],
    {},
    { server: 'local-postgres' },
    { tool: 'list_tables' },
    { server: 'local-postgres', tool: 42 },
    { server: '', tool: 'list_tables' },
    { server: 'local-postgres', tool: 'list_tables\nlist_rows' },
    { server: 'local-postgres', tool: 'list_tables', arguments: 'schema=public' },
    { server: 'local-postgres', tool: 'list_tables', arguments: ['public'] },
    { server: 'local-postgres', tool: 'list_tables', target: 'primary' },
    { server: 'local-postgres', tool: 'list_tables', operation: 'data_write' },
  ]) {
    const decision = decide(malformed);
    assert.equal(decision.outcome, 'denied', `${JSON.stringify(malformed)} should be denied`);
    assert.equal(decision.refusal, 'malformed-call', `${JSON.stringify(malformed)} should be malformed`);
    assert.equal(decision.call, null);
    assert.equal(parseDatabaseToolCall(malformed), null);
  }
});

test('a name longer than the boundary compares is not a name', () => {
  assert.equal(parseDatabaseToolCall({ server: 'a'.repeat(65), tool: 'list_tables' }), null);
  assert.ok(parseDatabaseToolCall({ server: 'a'.repeat(64), tool: 'list_tables' }));
});

test('a call with no arguments is well formed, and one is still refused if undeclared', () => {
  const parsed = parseDatabaseToolCall({ server: 'local-postgres', tool: 'list_tables' });
  assert.deepEqual(parsed?.arguments, {});
  assert.equal(decide({ server: 'local-postgres', tool: 'list_tables' }).outcome, 'allowed');

  const strict = project({
    mcp: `
    mcp:
      - server: local-postgres
        target: local-dev
        tools:
          - { name: list_tables, operation: metadata_read }`,
  });
  assert.equal(decide(LIST_TABLES, { config: strict }).refusal, 'argument-not-declared');
});

test('a binding cannot name a target the project never declared', () => {
  const invalid = validateDeclaration(JSON.parse(JSON.stringify({
    ...project(),
    tools: {
      ...project().tools,
      database: {
        enabled: true,
        mode: 'metadata-only',
        targets: [{ id: 'local-dev', environment: 'local', disposable: true }],
        mcp: [{ server: 'local-postgres', target: 'nowhere', tools: [{ name: 'list_tables', operation: 'metadata_read' }] }],
      },
    },
  })));
  assert.equal(invalid.valid, false);
  assert.ok(invalid.issues.some(issue => issue.code === 'database.mcp_target_unknown'));
});

test('a server or a tool declared twice is ambiguous, and ambiguity is denied', () => {
  /*
   * Validation refuses a duplicate outright, so this is constructed rather than
   * parsed: the evaluator must still fail closed if one ever reaches it, because a
   * configuration check is not the thing standing between a call and a database.
   */
  const base = project();
  const duplicateServer: ProjectConfig = {
    ...base,
    tools: {
      ...base.tools,
      database: {
        ...base.tools.database,
        mcp: [...(base.tools.database.mcp ?? []), ...(base.tools.database.mcp ?? [])],
      },
    },
  };
  assert.equal(decide(LIST_TABLES, { config: duplicateServer }).refusal, 'ambiguous-binding');

  const binding = (base.tools.database.mcp ?? [])[0];
  assert.ok(binding);
  const duplicateTool: ProjectConfig = {
    ...base,
    tools: {
      ...base.tools,
      database: {
        ...base.tools.database,
        mcp: [{ ...binding, tools: [binding.tools[0], binding.tools[0]] }],
      },
    },
  };
  assert.equal(decide(LIST_TABLES, { config: duplicateTool }).refusal, 'ambiguous-binding');
});

test('a binding cannot claim an operation that reads rows, writes, migrates or destroys', () => {
  /*
   * The schema pins every declared operation to `metadata_read`, so the four
   * consequential categories cannot be declared at all. This asserts both halves:
   * the declaration is refused, and a forged configuration is still denied at the
   * boundary rather than carried through to the capability layer.
   */
  const base = project();
  const binding = (base.tools.database.mcp ?? [])[0];
  assert.ok(binding);

  for (const operation of ['data_read', 'data_write', 'schema_change', 'destructive']) {
    const forged: unknown = {
      ...base,
      tools: {
        ...base.tools,
        database: {
          ...base.tools.database,
          mcp: [{ ...binding, tools: [{ name: 'list_tables', operation }] }],
        },
      },
    };
    assert.equal(
      validateDeclaration(JSON.parse(JSON.stringify(forged))).valid,
      false,
      `${operation} should not be declarable`,
    );

    const decision = decide(
      { server: 'local-postgres', tool: 'list_tables' },
      { config: forged as ProjectConfig },
    );
    assert.equal(decision.outcome, 'denied', `${operation} should be denied`);
    assert.equal(decision.decision?.outcome, 'denied');
    assert.ok(
      ['project-mode-forbids', 'policy-denies', 'capability-denied'].includes(decision.decision?.reason as string),
      `${operation} was denied for ${decision.decision?.reason}`,
    );
  }
});

test('an approval does not turn a denied database action into a permitted one', () => {
  const base = project();
  const binding = (base.tools.database.mcp ?? [])[0];
  assert.ok(binding);

  const approval: DatabaseApproval = {
    operation: 'data_write',
    target: 'local-dev',
    environment: 'local',
    grantedBy: 'a person',
    grantedAt: '2026-09-22T00:00:00.000Z',
  };
  const forged = {
    ...base,
    tools: {
      ...base.tools,
      database: {
        ...base.tools.database,
        mcp: [{ ...binding, tools: [{ name: 'write_rows', operation: 'data_write' }] }],
      },
    },
  } as unknown as ProjectConfig;

  const decision = decide({ server: 'local-postgres', tool: 'write_rows' }, { config: forged, approval });
  assert.equal(decision.outcome, 'denied');
  assert.equal(decision.decision?.reason, 'project-mode-forbids');

  // And the same approval cannot reach a production target by any route either.
  const production = decide(
    { server: 'local-postgres', tool: 'write_rows' },
    {
      config: {
        ...forged,
        tools: {
          ...forged.tools,
          database: {
            ...forged.tools.database,
            mcp: [{ ...binding, target: 'primary', tools: [{ name: 'write_rows', operation: 'data_write' }] }],
          },
        },
      } as unknown as ProjectConfig,
      approval: { ...approval, target: 'primary', environment: 'production' },
    },
  );
  assert.equal(production.outcome, 'denied');
  assert.equal(production.decision?.reason, 'policy-denies');
});

test('a role without the capability reaches nothing, whatever the binding says', () => {
  const decision = decide(LIST_TABLES, { actor: { kind: 'agent', role: 'frontend-engineer' } });
  assert.equal(decision.outcome, 'denied');
  assert.equal(decision.decision?.reason, 'capability-denied');

  const unknown = decide(LIST_TABLES, { actor: { kind: 'agent', role: 'nobody' } });
  assert.equal(unknown.outcome, 'denied');
  assert.equal(unknown.decision?.reason, 'capability-denied');
});

test('a decision is taken without reading a file, starting a process, or opening a socket', async () => {
  const source = await readFile(new URL('../core/database/tool-call.ts', import.meta.url), 'utf8');
  for (const forbidden of ['node:fs', 'node:net', 'node:child_process', 'node:dns', 'node:tls', 'node:http']) {
    assert.equal(source.includes(forbidden), false, `the boundary imports ${forbidden}`);
  }
});
