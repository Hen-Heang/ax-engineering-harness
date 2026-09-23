import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  capabilityEnforcement, capabilityIds, checkCommitMessage, checkRepositoryPath, checkWorkingBranch,
  CLI_CAPABILITIES, enforcedCapabilityIds, isSecretPath, planDigest, policy, validateDeclaration,
} from '../index.js';

/**
 * The delivery boundary, checked as structure rather than described in prose.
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

test('only the two process boundaries start a process', async () => {
  const allowed = new Set(['core/execution/command-runner.ts', 'core/execution/program.ts']);
  for (const file of [...await sources(join(harnessRoot, 'core')), ...await sources(join(harnessRoot, 'adapters'))]) {
    const code = await readFile(file, 'utf8');
    const name = relative(harnessRoot, file).replace(/\\/g, '/');
    if (/from 'node:child_process'/.test(code)) assert.ok(allowed.has(name), `${name} imports child_process`);
    // A property, not the phrase: comments explaining why it is never true are fine.
    assert.equal(/\bshell:\s*true\s*[,}\r\n]/.test(code), false, `${name} asks for a shell`);
  }
});

test('git is started only through the allowlisted client, and gh only by the GitHub adapter', async () => {
  for (const file of [...await sources(join(harnessRoot, 'core')), ...await sources(join(harnessRoot, 'adapters'))]) {
    const code = await readFile(file, 'utf8');
    const name = relative(harnessRoot, file).replace(/\\/g, '/');
    if (/runner\('git'|runProgram\('git'/.test(code)) assert.equal(name, 'core/git/client.ts', name);
    if (/runner\('gh'|runProgram\('gh'/.test(code)) assert.match(name, /^adapters\/github\//, name);
  }
});

test('core names no code host or provider, which reach it only as arguments', async () => {
  for (const file of await sources(join(harnessRoot, 'core'))) {
    const code = await readFile(file, 'utf8');
    for (const specifier of code.matchAll(/from\s+'([^']+)'/g)) {
      assert.doesNotMatch(specifier[1] ?? '', /adapters\/github/, `${relative(harnessRoot, file)} imports the GitHub adapter`);
    }
  }
});

test('the enforcement table covers the vocabulary and never calls a denial executable', () => {
  const rows = capabilityEnforcement();
  assert.deepEqual(rows.map(row => row.capability.id), [...capabilityIds]);
  for (const id of enforcedCapabilityIds) assert.ok(capabilityIds.includes(id), `${id} is not in the policy`);
  for (const row of rows) {
    if (row.capability.deniedToAllAgents) assert.equal(row.executable, 'denied', row.capability.id);
    if (row.capability.humanApproval) assert.equal(row.executable, 'requires-approval', row.capability.id);
    if (row.enforcedBy.length === 0) assert.notEqual(row.executable, 'yes', `${row.capability.id} is executable but nothing checks it`);
  }
  const byId = new Map(rows.map(row => [row.capability.id, row]));
  assert.equal(byId.get('production_deploy')?.executable, 'denied');
  assert.equal(byId.get('staging_deploy')?.executable, 'requires-approval');
  assert.equal(byId.get('create_pull_request')?.executable, 'requires-approval');
  assert.equal(byId.get('comment_issue_or_pr')?.executable, 'no');
  assert.equal(byId.get('database_write')?.executable, 'denied');
});

test('the CLI holds no denied capability, and every capability it holds is enforced somewhere', () => {
  const denied = policy.capabilities.filter(entry => entry.deniedToAllAgents).map(entry => entry.id);
  for (const id of CLI_CAPABILITIES) {
    assert.equal(denied.includes(id), false, id);
    if (!['read_code', 'read_docs'].includes(id)) assert.ok(enforcedCapabilityIds.includes(id), `${id} is held but not enforced`);
  }
});

test('create_branch no longer implies pushing; pushing and committing are separate capabilities', () => {
  const find = (id: string) => policy.capabilities.find(entry => entry.id === id);
  assert.doesNotMatch(find('create_branch')?.description ?? '', /\bpush a\b|and push/i);
  assert.ok(find('commit_worktree'));
  assert.ok(find('push_working_branch'));
});

test('working branch names require a prefix and refuse reserved lines', () => {
  assert.equal(checkWorkingBranch('feat/property-image-upload').ok, true);
  assert.equal(checkWorkingBranch('fix/a/b').ok, true);
  for (const name of ['main', 'develop', 'feature', 'feat', 'feat/', 'Feat/x', 'wip/x', '-x', 'feat/.hidden']) {
    assert.equal(checkWorkingBranch(name).ok, false, name);
  }
});

test('secret-looking paths are refused whatever their directory', () => {
  for (const path of ['.env', 'apps/web/.env.local', '.env.example', 'deploy/server.key', 'certs/site.pem', 'id_ed25519',
    'config/credentials.json', 'secrets/db.txt', '.ssh/config', '.npmrc', '.aws/credentials', 'gcp/service-account-prod.json']) {
    assert.equal(isSecretPath(path), true, path);
    assert.equal(checkRepositoryPath(path).ok, false, path);
  }
  for (const path of ['src/env.ts', 'docs/keys.md', 'src/secretary.ts', 'README.md']) {
    assert.equal(isSecretPath(path), false, path);
  }
  assert.deepEqual(checkRepositoryPath('src\\a.ts', 'win32'), { ok: true, value: 'src/a.ts' });
  assert.equal(checkRepositoryPath('src\\a.ts', 'linux').ok, false);
});

test('commit messages keep newlines and refuse other control characters', () => {
  assert.deepEqual(checkCommitMessage('feat: x\r\n\r\nbody'), { ok: true, value: 'feat: x\n\nbody' });
  assert.equal(checkCommitMessage('').ok, false);
  assert.equal(checkCommitMessage('feat: \u0007bell').ok, false);
  assert.equal(checkCommitMessage(`feat: ${'x'.repeat(120)}`).ok, false);
});

test('a plan digest depends on content, never on key order', () => {
  assert.equal(planDigest({ a: 1, b: [1, 2] }), planDigest({ b: [1, 2], a: 1 }));
  assert.notEqual(planDigest({ a: 1 }), planDigest({ a: 2 }));
  assert.match(planDigest({}), /^[0-9a-f]{16}$/);
});

function declaration(delivery: unknown) {
  return {
    schemaVersion: 1,
    project: { name: 'fixture', mode: 'single-repo', profile: 'harness-tooling' },
    context: {}, commands: {},
    tools: { codebase: { enabled: true }, docs: { enabled: true }, github: { enabled: true }, database: { enabled: false, mode: 'metadata-only' } },
    permissions: { direct_main_push: false, force_push: false, production_deploy: false, database_write: false, secrets_access: false },
    quality: { build: false, lint: false, typecheck: false, tests: false, integration_tests: false, security: false, review: true, eval: false, human_approval: true },
    limits: { max_retries: 1, max_duration_seconds: 60 },
    delivery,
  };
}

test('deployment targets are declared without credentials, once each, and completely', () => {
  const ok = validateDeclaration(declaration({
    git: { remote: 'origin', default_branch: 'develop' },
    deployment: { targets: [
      { id: 'web-preview', environment: 'preview', provider: 'github-actions', workflow: 'preview.yml' },
      { id: 'production', environment: 'production', provider: 'vercel' },
    ] },
  }));
  assert.equal(ok.valid, true, JSON.stringify(ok.valid ? [] : ok.issues));

  const codes = (delivery: unknown) => {
    const result = validateDeclaration(declaration(delivery));
    return result.valid ? [] : result.issues.map(issue => issue.code);
  };
  assert.ok(codes({ deployment: { targets: [{ id: 'a', environment: 'preview', provider: 'x', token: 'secret' }] } }).includes('schema.additionalProperties'));
  assert.ok(codes({ deployment: { targets: [{ id: 'a', environment: 'qa', provider: 'x' }] } }).includes('schema.enum'));
  assert.ok(codes({ deployment: { targets: [
    { id: 'a', environment: 'preview', provider: 'x' }, { id: 'a', environment: 'staging', provider: 'x' },
  ] } }).includes('delivery.target_duplicate'));
  assert.ok(codes({ deployment: { targets: [{ id: 'a', environment: 'preview', provider: 'github-actions' }] } }).includes('delivery.workflow_required'));
  assert.ok(codes({ deployment: { targets: [{ id: 'a', environment: 'preview', provider: 'github-actions', workflow: '../../x.yml' }] } }).includes('schema.pattern'));
  assert.ok(codes({ git: { remote: 'https://user:tok@github.com/a/b' } }).includes('schema.pattern'));
  assert.ok(codes({ git: { default_branch: '--force' } }).includes('schema.pattern'));
});
