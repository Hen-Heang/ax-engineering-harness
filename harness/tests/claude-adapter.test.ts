import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import {
  claudeConfigDirectory, claudePack, globalSkillFile, GLOBAL_SKILL, GLOBAL_SKILL_PATH,
  installGlobalSkill, planGlobalSkill,
} from '../index.js';

/**
 * The Claude adapter writes in two places, and they carry different risks.
 *
 * The project pack goes into a repository, where adoption already refuses to replace
 * anything. The global skill goes into somebody's own configuration directory, which
 * they may have arranged themselves and which no version control protects. These
 * tests never touch a real home directory; every path is built from a temporary one.
 */

async function directory(t: { after(fn: () => unknown): void }): Promise<string> {
  const base = await mkdtemp(join(tmpdir(), 'ax-claude-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  return base;
}

test('the project pack stays inside .claude and names the project', () => {
  const files = claudePack('demo-service', 'java-spring');

  assert.ok(files.every(file => file.path.startsWith('.claude/')));
  assert.ok(files.every(file => !file.path.includes('..')));
  assert.ok(files.every(file => file.contents.length > 0 && file.note.length > 0));

  const entry = files.find(file => file.path === '.claude/CLAUDE.md')?.contents ?? '';
  assert.match(entry, /# demo-service — Claude Code workspace/);
  assert.match(entry, /java-spring/);
  // The adapter defers to the neutral contract rather than restating it.
  assert.match(entry, /AGENTS\.md/);
  assert.match(entry, /remain authoritative/);
});

test('every generated skill can actually be invoked as one', () => {
  const skills = claudePack('demo', 'java-spring').filter(file => file.path.endsWith('SKILL.md'));
  assert.deepEqual(
    skills.map(file => file.path),
    [
      '.claude/skills/dev-plan/SKILL.md', '.claude/skills/develop/SKILL.md',
      '.claude/skills/debug/SKILL.md', '.claude/skills/code-review/SKILL.md',
      '.claude/skills/ui-review/SKILL.md', '.claude/skills/verify/SKILL.md',
      '.claude/skills/ax-task/SKILL.md',
    ],
  );

  for (const file of skills) {
    // Frontmatter is what makes the file a command instead of documentation that
    // merely looks like one, and the name must match the directory it lives in.
    const directoryName = file.path.split('/').at(-2);
    assert.match(file.contents, /^---\nname: /, `${file.path} has no frontmatter`);
    assert.match(file.contents, new RegExp(`^name: ${directoryName}$`, 'm'), file.path);
    assert.match(file.contents, /^description: \S.*$/m, `${file.path} has no description`);
  }
});

test('the generated workspace says its rules are not a sandbox', () => {
  const files = claudePack('demo', 'java-spring');
  const security = files.find(file => file.path === '.claude/rules/security.md')?.contents ?? '';
  assert.match(security, /not isolation|not a sandbox/);

  const verify = files.find(file => file.path === '.claude/skills/verify/SKILL.md')?.contents ?? '';
  assert.match(verify, /unrun/i);
  assert.match(verify, /Never report unrun or unavailable as passed/);
});

test('generated permissions deny the obvious secret files and destructive git', () => {
  const settings = claudePack('demo', 'java-spring')
    .find(file => file.path === '.claude/settings.json')?.contents ?? '';
  const parsed = JSON.parse(settings) as { permissions: { deny: string[] } };

  for (const pattern of ['Read(**/.env)', 'Read(**/*.pem)', 'Read(**/.ssh/**)', 'Bash(git push --force*)']) {
    assert.ok(parsed.permissions.deny.includes(pattern), `${pattern} should be denied`);
  }
});

test('no generated file carries a credential or a personal path', () => {
  const suspicious = /(ghp_|github_pat_|npm_[A-Za-z0-9]{20}|BEGIN [A-Z ]*PRIVATE KEY|C:\\\\Users\\\\)/;
  for (const file of [...claudePack('demo', 'java-spring'), { path: GLOBAL_SKILL_PATH, contents: GLOBAL_SKILL }]) {
    assert.doesNotMatch(file.contents, suspicious, `${file.path} looks like it contains a secret`);
  }
});

test('the global skill is a valid skill that describes the AX workflow', () => {
  assert.match(GLOBAL_SKILL, /^---\nname: ax-init\n/);
  assert.match(GLOBAL_SKILL, /^description: \S/m);
  for (const command of ['ax --version', 'ax init', 'ax init --write', 'ax doctor', 'ax validate']) {
    assert.ok(GLOBAL_SKILL.includes(command), `${command} is missing from the skill`);
  }
  // The steps that keep it safe in a repository it has never seen.
  assert.match(GLOBAL_SKILL, /Never overwrite/);
  assert.match(GLOBAL_SKILL, /Do not invent/);
  assert.match(GLOBAL_SKILL, /unknown/);
});

test('the configuration directory comes from the environment before the home directory', () => {
  assert.equal(
    claudeConfigDirectory({ CLAUDE_CONFIG_DIR: join(sep, 'elsewhere', 'config') }, join(sep, 'home', 'someone')),
    join(sep, 'elsewhere', 'config'),
  );
  assert.equal(
    claudeConfigDirectory({}, join(sep, 'home', 'someone')),
    join(sep, 'home', 'someone', '.claude'),
  );
  // An empty value is not a choice, so it does not win.
  assert.equal(
    claudeConfigDirectory({ CLAUDE_CONFIG_DIR: '  ' }, join(sep, 'home', 'someone')),
    join(sep, 'home', 'someone', '.claude'),
  );
  assert.equal(
    globalSkillFile(join(sep, 'c', '.claude')),
    join(sep, 'c', '.claude', 'skills', 'ax-init', 'SKILL.md'),
  );
});

test('installing is idempotent and never silently replaces someone else\'s file', async t => {
  const config = await directory(t);

  const absent = await planGlobalSkill(config);
  assert.equal(absent.state, 'absent');
  assert.equal((await installGlobalSkill(absent)).outcome, 'written');
  assert.equal(await readFile(absent.file, 'utf8'), GLOBAL_SKILL);

  const current = await planGlobalSkill(config);
  assert.equal(current.state, 'current');
  assert.equal((await installGlobalSkill(current)).outcome, 'unchanged');

  // Something else is there now. It might be theirs.
  await writeFile(absent.file, '# mine\n');
  const differs = await planGlobalSkill(config);
  assert.equal(differs.state, 'differs');
  assert.equal((await installGlobalSkill(differs)).outcome, 'kept');
  assert.equal(await readFile(absent.file, 'utf8'), '# mine\n', 'their file survives');

  // Replacing it takes an explicit instruction.
  assert.equal((await installGlobalSkill(differs, { force: true })).outcome, 'replaced');
  assert.equal(await readFile(absent.file, 'utf8'), GLOBAL_SKILL);
});

test('a file appearing between planning and installing is kept, not overwritten', async t => {
  const config = await directory(t);
  const plan = await planGlobalSkill(config);
  assert.equal(plan.state, 'absent');

  await mkdir(join(config, 'skills', 'ax-init'), { recursive: true });
  await writeFile(plan.file, '# written in the gap\n');

  assert.equal((await installGlobalSkill(plan)).outcome, 'kept');
  assert.equal(await readFile(plan.file, 'utf8'), '# written in the gap\n');
});
