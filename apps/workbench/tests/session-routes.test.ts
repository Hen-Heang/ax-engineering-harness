import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/*
 * The session, prompt, settings and provider routes, called directly with standard
 * Request objects against a temporary data home. The AI client is the fake in
 * fixtures/, enabled through the test-only override.
 */
const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-workbench-session-routes-')));
const repo = join(base, 'repo');
await mkdir(repo);
const token = 'd'.repeat(64);
process.env['AX_WORKBENCH_HOME'] = join(base, 'home');
process.env['AX_WORKBENCH_TOKEN'] = token;
process.env['AX_WORKBENCH_TEST'] = '1';
process.env['AX_WORKBENCH_CLAUDE_BIN'] = fileURLToPath(new URL('./fixtures/fake-claude.mjs', import.meta.url));

const projects = await import('../app/api/projects/route');
const tasks = await import('../app/api/tasks/route');
const sessionsRoute = await import('../app/api/sessions/route');
const sessionRoute = await import('../app/api/sessions/[id]/route');
const action = await import('../app/api/sessions/[id]/[action]/route');
const prompts = await import('../app/api/prompts/route');
const render = await import('../app/api/prompts/render/route');
const settings = await import('../app/api/settings/route');
const providers = await import('../app/api/providers/route');

test.after(() => rm(base, { recursive: true, force: true }));

const ORIGIN = 'http://127.0.0.1:4317';

function request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      host: '127.0.0.1:4317',
      cookie: `ax_workbench=${token}`,
      ...(method === 'GET' ? {} : { origin: ORIGIN, 'content-type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const one = (id: string) => ({ params: Promise.resolve({ id }) });
const two = (id: string, name: string) => ({ params: Promise.resolve({ id, action: name }) });

async function waitIdle(id: string): Promise<{ session: { status: string; turns: unknown[]; result: unknown }; history: { events: { kind: string }[] }[]; live: boolean }> {
  for (let i = 0; i < 200; i += 1) {
    const body = await (await sessionRoute.GET(request('GET', `/api/sessions/${id}`), one(id))).json();
    if (!body.live) return body;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('session did not settle');
}

let taskId = '';
let projectId = '';

test.before(async () => {
  const added = await projects.POST(request('POST', '/api/projects', { root: repo, name: 'Orders' }));
  const { project } = await added.json() as { project: { id: string } };
  projectId = project.id;
  const created = await tasks.POST(request('POST', '/api/tasks', { projectId: project.id, title: 'Add order cancellation' }));
  taskId = (await created.json() as { task: { id: string } }).task.id;
});

test('settings: Claude Code starts off, and only a boolean switches it', async () => {
  const initial = await (await settings.GET(request('GET', '/api/settings'))).json();
  assert.equal(initial.settings.claudeCode.enabled, false);
  assert.equal((await settings.PUT(request('PUT', '/api/settings', { claudeCodeEnabled: 'yes' }))).status, 400);

  const started = await sessionsRoute.POST(request('POST', '/api/sessions', { taskId, provider: 'claude-code', prompt: 'hi' }));
  assert.equal(started.status, 409, 'refused while switched off');

  const on = await settings.PUT(request('PUT', '/api/settings', { claudeCodeEnabled: true }));
  assert.equal(on.status, 200);
  assert.equal((await on.json()).settings.claudeCode.enabled, true);
});

test('providers reports the detected client and whether it is enabled', async () => {
  const body = await (await providers.GET(request('GET', '/api/providers?fresh=1'))).json();
  assert.equal(body.claudeCode.available, true);
  assert.equal(body.claudeCode.version, '9.9.9');
  assert.equal(body.manual.available, true);
  assert.equal(body.running, null);
});

test('prompts: built-ins are listed, a personal template saves, a built-in name is refused', async () => {
  const listed = await (await prompts.GET(request('GET', '/api/prompts'))).json();
  assert.ok(listed.templates.some((template: { id: string; builtIn: boolean }) => template.id === 'investigate' && template.builtIn));

  const source = '---\nid: bounded-task\ntitle: Bounded task\nphase: implement\n---\nGoal: {{task.title}}';
  assert.equal((await prompts.POST(request('POST', '/api/prompts', { source }))).status, 201);
  assert.equal((await prompts.POST(request('POST', '/api/prompts', { source: source.replace('bounded-task', 'investigate') }))).status, 409);
  assert.equal((await prompts.POST(request('POST', '/api/prompts', { source: 'no front matter' }))).status, 400);

  const rendered = await (await render.GET(request('GET', `/api/prompts/render?template=bounded-task&task=${taskId}`))).json();
  assert.equal(rendered.text, 'Goal: Add order cancellation');
  assert.deepEqual(rendered.missing, []);
  assert.equal((await render.GET(request('GET', `/api/prompts/render?template=nope&task=${taskId}`))).status, 404);
});

test('a draft is previewed from its text without creating anything', async () => {
  const before = (await (await tasks.GET(request('GET', '/api/tasks'))).json() as { tasks: unknown[] }).tasks.length;
  const draft = { templateId: 'investigate', projectId, title: 'Draft only task', description: 'Details typed so far.' };
  const response = await render.POST(request('POST', '/api/prompts/render', draft));
  assert.equal(response.status, 200);
  const body = await response.json() as { text: string; missing: string[]; template: { id: string } };
  assert.equal(body.template.id, 'investigate');
  assert.match(body.text, /Draft only task/);
  assert.match(body.text, /Details typed so far\./);
  assert.match(body.text, /Orders/);
  assert.deepEqual(body.missing, []);
  const after = (await (await tasks.GET(request('GET', '/api/tasks'))).json() as { tasks: unknown[] }).tasks.length;
  assert.equal(after, before, 'previewing creates no task');

  assert.equal((await render.POST(request('POST', '/api/prompts/render', { ...draft, title: '  ' }))).status, 400);
  assert.equal((await render.POST(request('POST', '/api/prompts/render', { ...draft, title: 'x'.repeat(201) }))).status, 400);
  assert.equal((await render.POST(request('POST', '/api/prompts/render', { ...draft, description: 'x'.repeat(16 * 1024 + 1) }))).status, 400);
  assert.equal((await render.POST(request('POST', '/api/prompts/render', { ...draft, templateId: 'nope' }))).status, 404);
  assert.equal((await render.POST(request('POST', '/api/prompts/render', { ...draft, projectId: 'nope' }))).status, 404);
  assert.equal((await render.POST(request('POST', '/api/prompts/render', draft, { origin: 'http://evil.example' }))).status, 403);
});

test('a session runs through the API: start, stream, follow up, result', async () => {
  const started = await sessionsRoute.POST(request('POST', '/api/sessions', {
    taskId, provider: 'claude-code', templateId: 'bounded-task', prompt: 'Goal: Add order cancellation',
    mode: 'bypassPermissions', args: ['--dangerously-skip-permissions'],
  }));
  assert.equal(started.status, 201);
  const { session } = await started.json() as { session: { id: string; mode: string; template: { edited: boolean } } };
  assert.equal(session.mode, 'read-only', 'extra body fields cannot change the mode');
  assert.equal(session.template.edited, false);

  const stream = await action.GET(request('GET', `/api/sessions/${session.id}/events`), two(session.id, 'events'));
  assert.equal(stream.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const text = await stream.text();
  assert.match(text, /event: (session-event|idle)/);

  let state = await waitIdle(session.id);
  assert.equal(state.session.status, 'idle');
  assert.ok(state.history[0]!.events.some(event => event.kind === 'assistant-text'));

  assert.equal((await action.POST(request('POST', `/api/sessions/${session.id}/messages`, { text: 'Refunds out of scope.' }), two(session.id, 'messages'))).status, 202);
  await waitIdle(session.id);
  assert.equal((await action.POST(request('POST', `/api/sessions/${session.id}/result`, {}), two(session.id, 'result'))).status, 202);
  state = await waitIdle(session.id);
  assert.equal(state.session.turns.length, 3);
  assert.ok(state.session.result);

  const idle = await (await action.GET(request('GET', `/api/sessions/${session.id}/events`), two(session.id, 'events'))).text();
  assert.match(idle, /event: idle/);

  const listed = await (await sessionsRoute.GET(request('GET', `/api/sessions?task=${taskId}`))).json();
  assert.equal(listed.sessions.length, 1);
});

test('session routes refuse unknown actions, cross-origin writes and unknown sessions', async () => {
  assert.equal((await action.POST(request('POST', '/api/sessions/session-x/delete', {}), two('session-x', 'delete'))).status, 404);
  assert.equal((await action.GET(request('GET', '/api/sessions/session-x/stop'), two('session-x', 'stop'))).status, 404);
  assert.equal((await action.POST(request('POST', '/api/sessions/session-x/stop', {}), two('session-x', 'stop'))).status, 404);
  assert.equal((await sessionRoute.GET(request('GET', '/api/sessions/..%2Fescape'), one('../escape'))).status, 404);
  const foreign = await sessionsRoute.POST(request('POST', '/api/sessions', { taskId, provider: 'manual', prompt: 'x' }, { origin: 'http://evil.example' }));
  assert.equal(foreign.status, 403);
  const noCookie = await providers.GET(request('GET', '/api/providers', undefined, { cookie: '' }));
  assert.equal(noCookie.status, 403);
});
