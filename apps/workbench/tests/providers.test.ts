import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { RESULT_OUTPUT_SCHEMA } from '@ax-harness/core';
import {
  claudeArgs, FORBIDDEN_FLAGS, isTransientLine, launchOf, parseClaudeLine, resolveClaude,
} from '../lib/server/providers/claude-code';
import { clientEnvironment } from '../lib/server/providers/process';

const fake = fileURLToPath(new URL('./fixtures/fake-claude.mjs', import.meta.url));
const appRoot = fileURLToPath(new URL('../', import.meta.url));

test('arguments are a fixed read-only vector, never carrying the prompt', () => {
  const first = claudeArgs({ resume: null, structured: false });
  assert.deepEqual(first, [
    '-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--permission-mode', 'plan', '--tools', 'Read,Grep,Glob', '--strict-mcp-config',
  ]);

  const resumed = claudeArgs({ resume: '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0', structured: true });
  assert.deepEqual(resumed.slice(10, 12), ['--resume', '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0']);
  assert.equal(resumed[12], '--json-schema');
  assert.deepEqual(JSON.parse(resumed[13]!), RESULT_OUTPUT_SCHEMA);

  for (const args of [first, resumed]) {
    for (const flag of FORBIDDEN_FLAGS) assert.ok(!args.includes(flag), `${flag} must never be passed`);
  }
});

test('a conversation id that could smuggle an argument is refused', () => {
  for (const id of ['--bare', 'a b c d e f g h', 'short', '../../etc', 'x'.repeat(200)]) {
    assert.throws(() => claudeArgs({ resume: id, structured: false }), /unexpected identifier/);
  }
});

test('no provider source passes a forbidden flag, reads credentials, or uses a shell', async () => {
  for (const file of ['claude-code.ts', 'process.ts']) {
    const text = await readFile(join(appRoot, 'lib', 'server', 'providers', file), 'utf8');
    const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\.credentials\.json|auth\.json|\.claude[\\/]projects/, `${file} must not touch client credentials or transcripts`);
    assert.doesNotMatch(code, /shell:\s*true/, `${file} must not use a shell`);
    assert.doesNotMatch(code, /cmd\.exe['"]|['"]\/c['"]/i, `${file} must not start cmd.exe`);
  }
  // The argument builder is the only place flags are chosen; it names none of the forbidden ones.
  const source = await readFile(join(appRoot, 'lib', 'server', 'providers', 'claude-code.ts'), 'utf8');
  // A Windows checkout may have CRLF line endings.
  const builder = (/export function claudeArgs[\s\S]*?\r?\n}\r?\n/.exec(source)?.[0] ?? '').replace(/\/\/.*$/gm, '');
  assert.ok(builder.length > 0);
  for (const flag of FORBIDDEN_FLAGS) assert.ok(!builder.includes(flag), `claudeArgs mentions ${flag}`);
});

test('the client environment withholds the workbench secret and API keys', () => {
  const env = clientEnvironment({
    PATH: '/bin', HOME: '/home/me', AX_WORKBENCH_TOKEN: 's', ANTHROPIC_API_KEY: 'k', anthropic_auth_token: 't', OPENAI_API_KEY: 'o', CLAUDE_CODE_OAUTH_TOKEN: 'c',
  });
  assert.deepEqual(Object.keys(env).sort(), ['HOME', 'PATH']);
});

test('the test client override is honoured only in a test run', async () => {
  const gated = await resolveClaude({ AX_WORKBENCH_CLAUDE_BIN: fake, PATH: '' }, process.platform);
  assert.ok(!gated.ok, 'without AX_WORKBENCH_TEST the override is ignored');

  const honoured = await resolveClaude({ AX_WORKBENCH_CLAUDE_BIN: fake, AX_WORKBENCH_TEST: '1' }, process.platform);
  assert.ok(honoured.ok);
  assert.equal(honoured.executable.viaNode, true);
  assert.deepEqual(launchOf(honoured.executable, ['-p']), { file: process.execPath, args: [fake, '-p'] });

  const relative = await resolveClaude({ AX_WORKBENCH_CLAUDE_BIN: 'fake.mjs', AX_WORKBENCH_TEST: '1' }, process.platform);
  assert.ok(!relative.ok);
});

test('an empty PATH reports Claude Code as not found', async () => {
  const result = await resolveClaude({ PATH: '' }, process.platform);
  assert.ok(!result.ok);
  assert.match(result.reason, /not found/);
});

test('stream-json lines become normalized events', () => {
  const lines = [
    { type: 'system', subtype: 'init', session_id: 'abc12345-ffff', model: 'm' },
    { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hel' } } },
    { type: 'stream_event', event: { type: 'message_start' } },
    { type: 'assistant', message: { content: [
      { type: 'thinking', thinking: 'hidden' },
      { type: 'text', text: 'Hello' },
      { type: 'tool_use', id: 't1', name: 'Grep', input: { pattern: 'cancel' } },
    ] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: [{ type: 'text', text: 'no\nmatches' }] }] } },
    { type: 'system', subtype: 'api_retry', attempt: 2 },
    { type: 'result', subtype: 'success', is_error: false, result: 'done', duration_ms: 10, total_cost_usd: 0.01, structured_output: { a: 1 },
      permission_denials: [{ tool_name: 'Edit', tool_input: { file_path: 'a.ts' } }] },
    { type: 'brand_new_event' },
  ];
  const events = lines.flatMap(value => parseClaudeLine(JSON.stringify(value), 3));
  assert.deepEqual(events.map(event => event.kind), [
    'started', 'text-delta', 'assistant-text', 'tool-use', 'tool-result', 'notice', 'permission-denied', 'result', 'other',
  ]);
  assert.ok(events.every(event => event.turn === 3));
  assert.deepEqual(events[0], { kind: 'started', turn: 3, providerSessionId: 'abc12345-ffff', model: 'm' });
  assert.deepEqual(events[3], { kind: 'tool-use', turn: 3, id: 't1', name: 'Grep', summary: 'cancel' });
  assert.deepEqual(events[4], { kind: 'tool-result', turn: 3, toolUseId: 't1', isError: true, summary: 'no matches' });
  assert.deepEqual(events[6], { kind: 'permission-denied', turn: 3, tool: 'Edit', summary: 'a.ts' });
  assert.deepEqual(events[7], { kind: 'result', turn: 3, isError: false, text: 'done', durationMs: 10, costUsd: 0.01, structured: { a: 1 } });
});

test('an error result is an error even when is_error is missing', () => {
  const [event] = parseClaudeLine(JSON.stringify({ type: 'result', subtype: 'error_max_turns' }), 1);
  assert.equal(event?.kind === 'result' && event.isError, true);
});

test('unparseable output is reported, not thrown', () => {
  assert.deepEqual(parseClaudeLine('Warning: something odd', 1).map(event => event.kind), ['notice']);
  assert.deepEqual(parseClaudeLine('[1,2]', 1).map(event => event.kind), ['other']);
});

test('only partial-text lines are treated as transient', () => {
  assert.equal(isTransientLine('{"type":"stream_event","event":{}}'), true);
  assert.equal(isTransientLine('{"type":"assistant","message":{}}'), false);
});
