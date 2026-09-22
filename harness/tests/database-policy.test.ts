import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Ajv } from 'ajv';
import schema from '../schemas/database-policy.schema.json' with { type: 'json' };
import {
  DATABASE_ENVIRONMENTS, DATABASE_OPERATIONS, databaseApprovalCovers, databasePolicy,
  evaluateDatabaseOperation, getDatabaseRule, isDatabaseOperationAllowed, parseProject,
  type Actor, type DatabaseApproval, type DatabaseDecision, type DatabaseOperation,
  type DatabaseRule, type ProjectConfig,
} from '../index.js';

/**
 * The database matrix is a contract, so these tests are largely a table: what the
 * shipped defaults say, what the schema refuses to let them say, and what the
 * evaluator decides. The cases that matter most are not the permitted ones but the
 * ones that must never fall through — an unknown verb, an undeclared target, a
 * duplicate declaration, and an approval granted for something else.
 */

const validateMatrix = new Ajv({ allErrors: true, strict: true }).compile(schema);

function project(overrides: {
  database?: boolean;
  targets?: string;
} = {}): ProjectConfig {
  const targets = overrides.targets ?? `
    targets:
      - { id: local-dev, environment: local, disposable: true }
      - { id: ci-scratch, environment: test, disposable: true }
      - { id: ci-shared, environment: test, disposable: false }
      - { id: staging-replica, environment: staging, disposable: false }
      - { id: primary, environment: production, disposable: false }`;
  const template = `schemaVersion: 1
project:
  name: database-fixture
  mode: single-repo
  profile: harness-tooling
context: {}
commands: {}
tools:
  codebase: { enabled: true }
  docs: { enabled: true }
  github: { enabled: true }
  database:
    enabled: ${overrides.database ?? true}
    mode: metadata-only${targets}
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
  const parsed = parseProject(template);
  if (!parsed.valid) throw new Error(`invalid database fixture: ${JSON.stringify(parsed.issues)}`);
  return parsed.config;
}

/** A role the policy grants `database_metadata`. */
const REVIEWER: Actor = { kind: 'agent', role: 'database-reviewer' };

function decide(
  operation: string,
  target: string,
  options: { actor?: Actor; config?: ProjectConfig; approval?: DatabaseApproval } = {},
): DatabaseDecision {
  return evaluateDatabaseOperation({
    actor: options.actor ?? REVIEWER,
    operation,
    target,
    project: options.config ?? project(),
    ...(options.approval === undefined ? {} : { approval: options.approval }),
  });
}

function rule(operation: DatabaseOperation, environment: string): DatabaseRule {
  const found = getDatabaseRule(operation, environment);
  assert.ok(found, `no rule for ${operation} in ${environment}`);
  return found;
}

test('the shipped matrix covers every operation in every environment exactly once', () => {
  assert.equal(databasePolicy.rules.length, DATABASE_OPERATIONS.length * DATABASE_ENVIRONMENTS.length);
  const seen = new Set<string>();
  for (const entry of databasePolicy.rules) {
    const key = `${entry.operation}/${entry.environment}`;
    assert.equal(seen.has(key), false, `${key} is declared twice`);
    seen.add(key);
    assert.ok(entry.reason.trim().length > 0, `${key} states no reason`);
  }
  for (const operation of DATABASE_OPERATIONS) {
    for (const environment of DATABASE_ENVIRONMENTS) {
      assert.ok(seen.has(`${operation}/${environment}`), `${operation}/${environment} is missing`);
    }
  }
});

test('the safe defaults deny production writes, migrations and destruction', () => {
  for (const operation of ['data_write', 'schema_change', 'destructive'] as const) {
    assert.equal(rule(operation, 'production').decision, 'deny',
      `${operation} must be denied in production`);
  }
  // Metadata is the one production operation with nothing to disclose.
  assert.equal(rule('metadata_read', 'production').decision, 'allow');
  assert.equal(rule('data_read', 'production').decision, 'require_approval');
});

test('the safe defaults never allow destruction outright, and never reach a shared environment', () => {
  for (const environment of DATABASE_ENVIRONMENTS) {
    const entry = rule('destructive', environment);
    assert.notEqual(entry.decision, 'allow',
      `destruction in ${environment} must not be allowed without a person`);
    if (entry.decision !== 'deny') {
      assert.equal(entry.requiresDisposableTarget, true,
        `destruction in ${environment} must require a disposable target`);
    }
  }
  assert.equal(rule('destructive', 'staging').decision, 'deny');
  assert.equal(rule('destructive', 'production').decision, 'deny');
});

test('nothing that changes data is allowed anywhere without a person', () => {
  for (const operation of ['data_write', 'schema_change', 'destructive'] as const) {
    for (const environment of DATABASE_ENVIRONMENTS) {
      assert.notEqual(rule(operation, environment).decision, 'allow',
        `${operation} in ${environment} must not be allowed by default`);
    }
  }
});

test('the schema refuses a matrix that weakens a production denial', () => {
  for (const operation of ['data_write', 'schema_change', 'destructive']) {
    for (const decision of ['allow', 'require_approval']) {
      const weakened = {
        schemaVersion: 1,
        id: 'weakened',
        description: 'A matrix that tries to permit a production change.',
        rules: [{
          operation, environment: 'production', decision,
          requiresDisposableTarget: true, reason: 'Someone decided this was fine.',
        }],
      };
      assert.equal(validateMatrix(weakened), false,
        `the schema must refuse ${decision} for ${operation} in production`);
    }
  }
});

test('the schema refuses destruction that does not require a disposable target', () => {
  const unguarded = {
    schemaVersion: 1,
    id: 'unguarded',
    description: 'A matrix that permits destruction of anything at all.',
    rules: [{
      operation: 'destructive', environment: 'test', decision: 'require_approval',
      requiresDisposableTarget: false, reason: 'Test databases are all the same.',
    }],
  };
  assert.equal(validateMatrix(unguarded), false);
});

test('a declaration cannot call a production database disposable', () => {
  const claimed = parseProject(`schemaVersion: 1
project: { name: p, mode: single-repo, profile: harness-tooling }
context: {}
commands: {}
tools:
  codebase: { enabled: true }
  docs: { enabled: true }
  github: { enabled: true }
  database:
    enabled: true
    mode: metadata-only
    targets:
      - { id: primary, environment: production, disposable: true }
permissions:
  direct_main_push: false
  force_push: false
  production_deploy: false
  database_write: false
  secrets_access: false
quality:
  build: false
  lint: false
  typecheck: false
  tests: false
  integration_tests: false
  security: false
  review: true
  eval: false
  human_approval: true
limits: { max_retries: 0, max_duration_seconds: 1 }
`);
  assert.equal(claimed.valid, false);
});

test('an operation outside the vocabulary is denied, never coerced', () => {
  for (const operation of ['', ' ', 'DATA_WRITE', 'data-write', 'drop_everything', 'read', '__proto__']) {
    const decision = decide(operation, 'local-dev');
    assert.equal(decision.outcome, 'denied', `${operation} must be denied`);
    assert.equal(decision.outcome === 'denied' && decision.reason, 'unknown-operation');
  }
});

test('a target the project never declared is denied', () => {
  const decision = decide('metadata_read', 'some-other-database');
  assert.equal(decision.outcome, 'denied');
  assert.equal(decision.outcome === 'denied' && decision.reason, 'unknown-target');
});

test('a project declaring no targets at all can authorise nothing', () => {
  const none = project({ targets: '' });
  for (const operation of DATABASE_OPERATIONS) {
    const decision = decide(operation, 'local-dev', { config: none });
    assert.equal(decision.outcome, 'denied');
  }
});

test('a target declared twice is ambiguous, and ambiguity is denied', () => {
  const duplicated = project({
    targets: `
    targets:
      - { id: shared, environment: test, disposable: true }
      - { id: shared, environment: production, disposable: false }`,
  });
  const decision = decide('metadata_read', 'shared', { config: duplicated });
  assert.equal(decision.outcome, 'denied');
  assert.equal(decision.outcome === 'denied' && decision.reason, 'ambiguous-target');
});

test('production writes, migrations and destruction are refused by the matrix itself', () => {
  for (const operation of ['data_write', 'schema_change', 'destructive'] as const) {
    const decision = decide(operation, 'primary');
    assert.equal(decision.outcome, 'denied');
    assert.equal(decision.outcome === 'denied' && decision.reason, 'policy-denies');
    // The reason returned is the rule's own, so a refusal explains itself.
    assert.equal(decision.explanation, rule(operation, 'production').reason);
  }
});

test('destruction of a test database requires the target to be declared disposable', () => {
  const guarded = decide('destructive', 'ci-shared');
  assert.equal(guarded.outcome, 'denied');
  assert.equal(guarded.outcome === 'denied' && guarded.reason, 'target-not-disposable');

  /*
   * And disposability is necessary rather than sufficient. The same operation against
   * the disposable target gets past that gate and is still refused, because v1's
   * declaration permits metadata only.
   */
  const disposable = decide('destructive', 'ci-scratch');
  assert.equal(disposable.outcome, 'denied');
  assert.equal(disposable.outcome === 'denied' && disposable.reason, 'project-mode-forbids');
});

test('a metadata-only declaration narrows what the matrix would otherwise permit', () => {
  // The matrix allows reading rows locally; the project says metadata only, and the
  // narrower of the two governs.
  assert.equal(rule('data_read', 'local').decision, 'allow');
  const decision = decide('data_read', 'local-dev');
  assert.equal(decision.outcome, 'denied');
  assert.equal(decision.outcome === 'denied' && decision.reason, 'project-mode-forbids');
});

test('reading structure is permitted in every environment for a role that holds it', () => {
  for (const target of ['local-dev', 'ci-scratch', 'staging-replica', 'primary']) {
    const decision = decide('metadata_read', target);
    assert.equal(decision.outcome, 'allowed', `metadata_read on ${target} should be allowed`);
    assert.equal(isDatabaseOperationAllowed(decision), true);
    assert.equal(decision.outcome === 'allowed' && decision.capability, 'database_metadata');
  }
});

test('the capability layer still refuses when the tool is off or the role lacks it', () => {
  const off = decide('metadata_read', 'local-dev', { config: project({ database: false }) });
  assert.equal(off.outcome, 'denied');
  assert.equal(off.outcome === 'denied' && off.reason, 'capability-denied');

  for (const actor of [
    { kind: 'agent', role: 'frontend-engineer' } as const,
    { kind: 'agent', role: 'not-a-role' } as const,
    { kind: 'human-cli' } as const,
  ]) {
    const decision = decide('metadata_read', 'local-dev', { actor });
    assert.equal(decision.outcome, 'denied', `${JSON.stringify(actor)} must be denied`);
    assert.equal(decision.outcome === 'denied' && decision.reason, 'capability-denied');
  }
});

test('no matrix row can widen v1: only metadata reading is ever permitted', () => {
  /*
   * A tripwire rather than a restatement. Every operation but `metadata_read` is spent
   * against `database_write`, which the capability policy denies to every agent, and
   * the declaration permits metadata only. If somebody later raises either ceiling
   * deliberately this test fails and says so; if one is weakened by accident, it also
   * fails, which is the point.
   */
  for (const actor of [REVIEWER, { kind: 'agent', role: 'backend-engineer' } as const, { kind: 'agent', role: 'investigator' } as const]) {
    for (const operation of DATABASE_OPERATIONS) {
      for (const target of ['local-dev', 'ci-scratch', 'ci-shared', 'staging-replica', 'primary']) {
        const decision = decide(operation, target, { actor });
        if (operation === 'metadata_read') continue;
        assert.equal(decision.outcome, 'denied',
          `${operation} on ${target} reached ${decision.outcome}; v1 permits metadata only`);
      }
    }
  }
});

test('an approval covers the exact operation, target and environment it names', () => {
  const approval: DatabaseApproval = {
    operation: 'data_read',
    target: 'staging-replica',
    environment: 'staging',
    grantedBy: 'a reviewer',
    grantedAt: '2026-09-22T09:00:00.000Z',
  };
  assert.equal(databaseApprovalCovers(approval, 'data_read', 'staging-replica', 'staging'), true);
});

test('an approval cannot be reused once the action or the target changes', () => {
  const approval: DatabaseApproval = {
    operation: 'data_read',
    target: 'staging-replica',
    environment: 'staging',
    grantedBy: 'a reviewer',
    grantedAt: '2026-09-22T09:00:00.000Z',
  };

  // A different verb against the same database.
  assert.equal(databaseApprovalCovers(approval, 'data_write', 'staging-replica', 'staging'), false);
  assert.equal(databaseApprovalCovers(approval, 'destructive', 'staging-replica', 'staging'), false);
  // The same verb against a different database.
  assert.equal(databaseApprovalCovers(approval, 'data_read', 'primary', 'staging'), false);
  // The same name after it moved environment, which is a different database.
  assert.equal(databaseApprovalCovers(approval, 'data_read', 'staging-replica', 'production'), false);
  // Nothing at all.
  assert.equal(databaseApprovalCovers(undefined, 'data_read', 'staging-replica', 'staging'), false);
});

test('an approval nobody granted, or that nobody can date, is not an approval', () => {
  const base: DatabaseApproval = {
    operation: 'data_read',
    target: 'staging-replica',
    environment: 'staging',
    grantedBy: 'a reviewer',
    grantedAt: '2026-09-22T09:00:00.000Z',
  };
  for (const grantedBy of ['', '   ', '\t']) {
    assert.equal(databaseApprovalCovers({ ...base, grantedBy }, 'data_read', 'staging-replica', 'staging'), false);
  }
  for (const grantedAt of ['', 'yesterday', 'soon', 'not-a-date']) {
    assert.equal(databaseApprovalCovers({ ...base, grantedAt }, 'data_read', 'staging-replica', 'staging'), false);
  }
});

test('a decision is taken without reading a file, starting a process, or opening a socket', async () => {
  /*
   * Asserted against the source rather than described in a comment. The claim this
   * milestone makes is that evaluating a database policy touches no database and runs
   * nothing, and an import added later would break that silently.
   */
  const forbidden = [
    'node:fs', 'node:fs/promises', 'node:child_process', 'node:net', 'node:http', 'node:https',
    'node:dgram', 'node:tls', 'node:worker_threads', 'node:vm', 'node:process',
  ];
  for (const file of ['evaluate.ts', 'policy.ts']) {
    const code = await readFile(new URL(`../core/database/${file}`, import.meta.url), 'utf8');
    for (const specifier of forbidden) {
      assert.equal(code.includes(`'${specifier}'`), false,
        `core/database/${file} imports ${specifier}; a policy decision must reach nothing`);
    }
  }
});
