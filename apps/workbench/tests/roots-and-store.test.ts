import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import test, { type TestContext } from 'node:test';
import { workbenchHome } from '../lib/server/home';
import { checkProjectRoot } from '../lib/server/roots';
import { WorkbenchStore } from '../lib/server/store';

async function sandbox(t: TestContext) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-workbench-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const home = join(base, 'home');
  const repo = join(base, 'repo');
  await mkdir(repo);
  return { base, home, repo };
}

test('the data home follows the platform, and an absolute override wins', () => {
  assert.equal(workbenchHome({ LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }, 'win32', 'C:\\Users\\me'), join('C:\\Users\\me\\AppData\\Local', 'ax-workbench'));
  assert.equal(workbenchHome({}, 'darwin', '/Users/me'), join('/Users/me', 'Library', 'Application Support', 'ax-workbench'));
  assert.equal(workbenchHome({}, 'linux', '/home/me'), join('/home/me', '.local', 'share', 'ax-workbench'));
  assert.equal(workbenchHome({ AX_WORKBENCH_HOME: '/srv/wb' }, 'linux', '/home/me'), '/srv/wb');
  // A relative override is ignored rather than resolved against wherever the server started.
  assert.equal(workbenchHome({ AX_WORKBENCH_HOME: 'records' }, 'linux', '/home/me'), join('/home/me', '.local', 'share', 'ax-workbench'));
});

test('a project root must be an existing, absolute, local directory', async t => {
  const { base, home, repo } = await sandbox(t);
  const file = join(base, 'notes.txt');
  await writeFile(file, 'x');

  assert.deepEqual(await checkProjectRoot(repo, home), { ok: true, root: repo });
  const reasons = async (input: unknown, platform: NodeJS.Platform = process.platform) => {
    const result = await checkProjectRoot(input, home, platform);
    return result.ok ? 'ok' : result.reason;
  };
  assert.equal(await reasons(42), 'not-a-string');
  assert.equal(await reasons('   '), 'empty');
  assert.equal(await reasons('relative/path'), 'relative');
  assert.equal(await reasons(`${repo}\u0000`), 'control-characters');
  assert.equal(await reasons(join(base, 'missing')), 'missing');
  assert.equal(await reasons(file), 'not-a-directory');
  assert.equal(await reasons(parse(repo).root), 'filesystem-root');
  assert.equal(await reasons('\\\\server\\share\\repo', 'win32'), 'network-or-device');
  assert.equal(await reasons('\\\\?\\C:\\repo', 'win32'), 'network-or-device');
  assert.equal(await reasons('x'.repeat(1100)), 'too-long');
});

test('the workbench data directory cannot be registered as a project, nor can its parent', async t => {
  const { base, home } = await sandbox(t);
  await mkdir(join(home, 'tasks'), { recursive: true });
  for (const candidate of [home, join(home, 'tasks'), base]) {
    const result = await checkProjectRoot(candidate, home);
    assert.equal(result.ok ? 'ok' : result.reason, 'inside-workbench-data', candidate);
  }
});

test('a linked root is stored as the directory it really is', async t => {
  const { base, home, repo } = await sandbox(t);
  const link = join(base, 'link-to-repo');
  // A junction needs no elevated privilege on Windows; elsewhere a directory symlink.
  await symlink(repo, link, process.platform === 'win32' ? 'junction' : 'dir');
  const result = await checkProjectRoot(link, home);
  assert.deepEqual(result, { ok: true, root: repo });
});

test('a task is created, survives a new store instance, and reopens unchanged', async t => {
  const { home, repo } = await sandbox(t);
  let clock = Date.parse('2026-11-30T09:00:00.000Z');
  const now = () => new Date(clock);

  const first = new WorkbenchStore(home, { now });
  const project = await first.addProject({ root: repo, name: 'Ledger API' });
  assert.ok(project.ok);
  assert.match(project.value.id, /^ledger-api-[0-9a-f]{6}$/);

  const created = await first.createTask({ projectId: project.value.id, title: 'Add cancellation', description: 'Scope:\n- service only', acceptanceChecks: ['Unit tests pass'] });
  assert.ok(created.ok, JSON.stringify(!created.ok && created.error));

  clock += 60_000;
  const edited = await first.updateTask(created.value.id, { phase: 'load-context', acceptanceChecks: [{ id: 'check-1', text: 'Unit tests pass', state: 'failed' }] });
  assert.ok(edited.ok);

  // A different store over the same directory stands in for a restarted server.
  const second = new WorkbenchStore(home, { now });
  const reopened = await second.getTask(created.value.id);
  assert.ok(reopened.ok);
  assert.deepEqual(reopened.value, edited.value);
  assert.equal(reopened.value.description, 'Scope:\n- service only');
  assert.deepEqual((await second.listTasks(project.value.id)).tasks.map(task => task.id), [created.value.id]);
  assert.equal((await readdir(join(home, 'tasks'))).filter(name => name.endsWith('.tmp')).length, 0, 'no temporary files remain');
});

test('the same directory cannot be registered twice', async t => {
  const { home, repo } = await sandbox(t);
  const store = new WorkbenchStore(home);
  assert.ok((await store.addProject({ root: repo })).ok);
  const again = await store.addProject({ root: process.platform === 'win32' ? repo.toUpperCase() : repo });
  assert.equal(again.ok ? 'ok' : again.error.code, 'conflict');
});

test('a task must belong to a registered project and pass the core rules', async t => {
  const { home, repo } = await sandbox(t);
  const store = new WorkbenchStore(home);
  const project = await store.addProject({ root: repo });
  assert.ok(project.ok);
  const orphan = await store.createTask({ projectId: 'nobody', title: 'x' });
  assert.equal(orphan.ok ? 'ok' : orphan.error.code, 'invalid');
  const untitled = await store.createTask({ projectId: project.value.id, title: '' });
  assert.equal(untitled.ok ? 'ok' : untitled.error.code, 'invalid');
  const created = await store.createTask({ projectId: project.value.id, title: 'Real task' });
  assert.ok(created.ok);
  const skipped = await store.updateTask(created.value.id, { phase: 'verify' });
  assert.equal(skipped.ok ? 'ok' : skipped.error.code, 'invalid');
});

test('identifiers that could name another path are never looked up', async t => {
  const { home } = await sandbox(t);
  const store = new WorkbenchStore(home);
  for (const id of ['../projects', '..\\projects', 'task-1/../../x', 'TASK', '', 'a'.repeat(80)]) {
    const result = await store.getTask(id);
    assert.equal(result.ok ? 'ok' : result.error.code, 'not-found', id);
  }
});

test('a record that no longer validates is reported, not dropped or repaired', async t => {
  const { home, repo } = await sandbox(t);
  const store = new WorkbenchStore(home);
  const project = await store.addProject({ root: repo });
  assert.ok(project.ok);
  const created = await store.createTask({ projectId: project.value.id, title: 'Good' });
  assert.ok(created.ok);
  await writeFile(join(home, 'tasks', 'task-broken.json'), '{ not json');
  await writeFile(join(home, 'tasks', 'task-edited.json'), JSON.stringify({ ...created.value, id: 'task-edited', phase: 'ship-it' }));

  const listed = await store.listTasks();
  assert.deepEqual(listed.tasks.map(task => task.id), [created.value.id]);
  assert.deepEqual(listed.unreadable.map(entry => entry.file).sort(), ['task-broken.json', 'task-edited.json']);
  assert.match(await readFile(join(home, 'tasks', 'task-broken.json'), 'utf8'), /not json/, 'the bad file is left as found');
});
