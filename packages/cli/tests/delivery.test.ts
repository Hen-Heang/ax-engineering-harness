import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

/**
 * The delivery commands driven as a person drives them, in a real repository.
 *
 * Each test builds a throwaway repository with a local bare remote, adopts AX in it
 * with `ax init --write`, and then runs `ax git`, `ax pr`, `ax ci`, `ax deploy` and
 * `ax doctor` as child processes. No test reaches GitHub: the remote is a directory,
 * so anything that would need GitHub stops at "not a github.com repository" first.
 */

const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));
const tsx = import.meta.resolve('tsx');

function ax(cwd: string, ...args: string[]) {
  return spawnSync(process.execPath, ['--import', tsx, entry, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, npm_lifecycle_event: '' },
  });
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

/** git init → initial commit → bare remote → ax init --write, as the acceptance flow describes. */
function adopted(t: { after(fn: () => unknown): void }): { root: string; remote: string } {
  const base = mkdtempSync(join(tmpdir(), 'ax-delivery-cli-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, 'web-app');
  const remote = join(base, 'remote.git');
  cpSync(join(fixtures, 'nextjs'), root, { recursive: true });
  git(base, 'init', '-q', '--bare', remote);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'AX Test');
  git(root, 'config', 'user.email', 'ax@example.invalid');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'chore: initial');
  git(root, 'remote', 'add', 'origin', remote);
  git(root, 'push', '-q', '-u', 'origin', 'main');
  git(root, 'remote', 'set-head', 'origin', 'main');

  const init = ax(root, 'init', '--write');
  assert.equal(init.status, 0, init.stdout + init.stderr);
  // Adoption is committed by the person, as it would be in practice.
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'chore: adopt AX');
  git(root, 'push', '-q', 'origin', 'main');
  return { root, remote };
}

const planId = (stdout: string) => /Plan: ([0-9a-f]{16})/.exec(stdout)?.[1];

test('ax git previews, then commits exactly the named file to a new branch and pushes it', t => {
  const { root, remote } = adopted(t);
  writeFileSync(join(root, 'index.js'), 'export const greeting = "hello";\n');
  writeFileSync(join(root, 'notes.txt'), 'not part of this change\n');
  const args = ['git', '--branch', 'feat/greeting', '--message', 'feat: add a greeting', '--file', 'index.js'];

  const preview = ax(root, ...args);
  assert.equal(preview.status, 0, preview.stdout + preview.stderr);
  assert.match(preview.stdout, /AX Git Plan/);
  assert.match(preview.stdout, /default branch\s+main \(remote-head\)/);
  assert.match(preview.stdout, /feat\/greeting \(new\)/);
  assert.match(preview.stdout, /CREATE_BRANCH\s+create_branch\s+ALLOWED/);
  assert.match(preview.stdout, /PUSH_BRANCH\s+push_working_branch\s+ALLOWED/);
  assert.match(preview.stdout, /force_push\s+DENIED/);
  assert.match(preview.stdout, /direct_main_push\s+DENIED/);
  assert.match(preview.stdout, /notes\.txt/, 'unrelated changes are listed as left alone');
  assert.match(preview.stdout, /Nothing executed\./);
  assert.equal(git(root, 'branch', '--show-current'), 'main', 'the preview changed nothing');

  const id = planId(preview.stdout);
  assert.ok(id, 'the preview prints a plan identifier');
  const executed = ax(root, ...args, '--execute', '--plan', id as string);
  assert.equal(executed.status, 0, executed.stdout + executed.stderr);
  assert.match(executed.stdout, /outcome\s+SUCCEEDED/);
  assert.equal(git(root, 'branch', '--show-current'), 'feat/greeting');
  assert.equal(git(root, 'show', '--name-only', '--format=', 'HEAD'), 'index.js');
  assert.equal(git(remote, 'rev-parse', 'refs/heads/feat/greeting'), git(root, 'rev-parse', 'HEAD'));
  assert.match(git(root, 'status', '--porcelain'), /\?\? notes\.txt/);

  const records = readdirSync(join(root, '.ax', 'runs', 'delivery'));
  assert.equal(records.length, 1);
  const record = JSON.parse(readFileSync(join(root, '.ax', 'runs', 'delivery', records[0] as string), 'utf8')) as Record<string, unknown>;
  assert.equal(record['operation'], 'git');
  assert.deepEqual(record['files'], ['index.js']);
  assert.equal(JSON.stringify(record).includes(root), false, 'no absolute path is recorded');
});

test('ax git refuses to execute without the preview identifier, or with a stale one', t => {
  const { root } = adopted(t);
  writeFileSync(join(root, 'index.js'), 'export const a = 1;\n');
  const args = ['git', '--branch', 'feat/a', '--message', 'feat: a', '--file', 'index.js'];
  assert.equal(ax(root, ...args, '--execute').status, 2);
  assert.equal(ax(root, ...args, '--plan', 'abcdef0123456789').status, 2, '--plan without --execute is a usage error');
  assert.equal(ax(root, ...args, '--force').status, 2, 'there is no force option');
  // Files need a message; no files at all is a push-only retry, blocked here because
  // feat/a is not the checked-out branch.
  assert.equal(ax(root, 'git', '--branch', 'feat/a', '--file', 'index.js').status, 2);
  const retry = ax(root, 'git', '--branch', 'feat/a');
  assert.equal(retry.status, 1);
  assert.match(retry.stdout, /no-files/);

  const id = planId(ax(root, ...args).stdout) as string;
  writeFileSync(join(root, 'index.js'), 'export const a = 2;\n');
  const stale = ax(root, ...args, '--execute', '--plan', id);
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /REFUSED/);
  assert.match(stale.stdout, /plan-changed/);
  assert.equal(git(root, 'branch', '--show-current'), 'main');
});

test('ax git never prints the contents of a secret it refuses', t => {
  const { root } = adopted(t);
  writeFileSync(join(root, '.env'), 'API_TOKEN=do-not-print-this-value\n');
  const result = ax(root, 'git', '--branch', 'feat/a', '--message', 'feat: a', '--file', '.env');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /secret-path/);
  assert.equal((result.stdout + result.stderr).includes('do-not-print-this-value'), false);
});

test('ax git refuses the default branch as a target', t => {
  const { root, remote } = adopted(t);
  writeFileSync(join(root, 'index.js'), 'export const a = 3;\n');
  const result = ax(root, 'git', '--branch', 'main', '--message', 'feat: a', '--file', 'index.js');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /reserved|default branch/);
  assert.equal(git(remote, 'rev-parse', 'refs/heads/main'), git(root, 'rev-parse', 'HEAD'));
});

test('ax pr and ax ci stop before contacting anything when the remote is not GitHub', t => {
  const { root } = adopted(t);
  const pr = ax(root, 'pr', '--title', 'feat: x');
  assert.equal(pr.status, 1);
  assert.match(pr.stdout, /not-github/);
  assert.match(pr.stdout, /Nothing created/);
  assert.equal(ax(root, 'pr').status, 2, 'a pull request needs a title');
  assert.equal(ax(root, 'pr', '--title', 'x', '--execute', '--plan', 'abcdef0123456789').status, 2, 'execution needs an approver');
  assert.equal(ax(root, 'pr', '--title', 'x', '--merge').status, 2, 'there is no merge option');

  const ci = ax(root, 'ci');
  assert.equal(ci.status, 1);
  assert.match(ci.stderr, /not a github\.com repository/);
  assert.equal(ax(root, 'ci', '--commit', 'abc').status, 2);
});

test('ax deploy lists targets, and production is denied with no way around it', t => {
  const { root } = adopted(t);
  appendFileSync(join(root, '.ax', 'project.yaml'), `delivery:
  deployment:
    targets:
      - id: web-preview
        environment: preview
        provider: github-actions
        workflow: preview.yml
      - id: production
        environment: production
        provider: vercel
`);
  const listed = ax(root, 'deploy');
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.match(listed.stdout, /web-preview\s+preview\s+github-actions\s+preview_deploy ALLOWED/);
  assert.match(listed.stdout, /production\s+production\s+vercel\s+production_deploy DENIED/);

  const production = ax(root, 'deploy', '--target', 'production');
  assert.equal(production.status, 1);
  assert.match(production.stdout, /\nDENIED\n/);
  assert.match(production.stdout, /Production deployment is denied by AX v0\.x policy/);
  assert.match(production.stdout, /Nothing deployed/);

  const forced = ax(root, 'deploy', '--target', 'production', '--execute', '--plan', '0000000000000000', '--approved-by', 'owner');
  assert.equal(forced.status, 1);
  assert.match(forced.stdout, /REFUSED/);
  assert.equal(ax(root, 'deploy', '--target', 'production', '--force').status, 2);

  const unknown = ax(root, 'deploy', '--target', 'nowhere');
  assert.equal(unknown.status, 1);
  assert.match(unknown.stdout, /No deployment target "nowhere"/);

  const preview = ax(root, 'deploy', '--target', 'web-preview');
  assert.equal(preview.status, 1, 'blocked: no quality run, no workflow file, not a GitHub remote');
  assert.match(preview.stdout, /quality-not-passed/);
  assert.match(preview.stdout, /Nothing deployed/);
});

test('ax doctor reports delivery readiness without changing anything', t => {
  const { root } = adopted(t);
  const before = git(root, 'rev-parse', 'HEAD');
  const result = ax(root, 'doctor');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /\nGit\n/);
  assert.match(result.stdout, /default branch\s+main \(remote-head\)/);
  assert.match(result.stdout, /Git branch workflow\s+READY/);
  assert.match(result.stdout, /PR workflow\s+UNAVAILABLE\s+tools\.github is disabled/);
  assert.match(result.stdout, /production deploy\s+DENIED/);
  assert.equal(git(root, 'rev-parse', 'HEAD'), before);
  assert.equal(git(root, 'status', '--porcelain'), '');
});

test('every delivery command explains itself', () => {
  for (const command of ['git', 'pr', 'ci', 'deploy']) {
    const help = ax(tmpdir(), command, '--help');
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, new RegExp(`Usage: ax ${command}`));
  }
});
