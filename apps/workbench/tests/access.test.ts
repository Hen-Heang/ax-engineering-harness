import assert from 'node:assert/strict';
import test from 'node:test';
import { configuredToken, cookieValue, decideAccess, isLoopbackHost } from '../lib/server/access';

const token = 'a'.repeat(64);
const good = { method: 'GET', host: '127.0.0.1:4317', origin: null, cookieToken: token };

test('without a launcher secret nothing is served', () => {
  assert.equal(configuredToken({}), null);
  assert.equal(configuredToken({ AX_WORKBENCH_TOKEN: 'short' }), null, 'a weak secret is treated as none');
  const decision = decideAccess(good, null);
  assert.equal(decision.ok ? 200 : decision.status, 503);
});

test('a loopback request carrying the secret is allowed', () => {
  assert.deepEqual(decideAccess(good, token), { ok: true });
  assert.deepEqual(decideAccess({ ...good, host: 'localhost:4317' }, token), { ok: true });
  assert.deepEqual(decideAccess({ ...good, method: 'PATCH', origin: 'http://127.0.0.1:4317' }, token), { ok: true });
});

test('a rebinding host name is refused even with the right secret', () => {
  for (const host of ['evil.example:4317', '127.0.0.1.evil.example', '0.0.0.0:4317', '192.168.1.10:4317', null, '']) {
    const decision = decideAccess({ ...good, host }, token);
    assert.equal(decision.ok ? 200 : decision.status, 403, String(host));
  }
  assert.equal(isLoopbackHost('[::1]:4317'), true);
});

test('another origin is refused, and a write must say where it came from', () => {
  for (const origin of ['http://evil.example', 'http://127.0.0.1:9999', 'https://127.0.0.1:4317', 'null']) {
    const decision = decideAccess({ ...good, method: 'POST', origin }, token);
    assert.equal(decision.ok ? 200 : decision.status, 403, origin);
  }
  const anonymousWrite = decideAccess({ ...good, method: 'POST', origin: null }, token);
  assert.equal(anonymousWrite.ok ? 200 : anonymousWrite.status, 403);
});

test('a missing or wrong secret is refused', () => {
  for (const cookieToken of [null, '', 'b'.repeat(64), token.slice(1)]) {
    const decision = decideAccess({ ...good, cookieToken }, token);
    assert.equal(decision.ok ? 200 : decision.status, 403);
  }
});

test('the access cookie is read from the cookie header by exact name', () => {
  assert.equal(cookieValue('theme=dark; ax_workbench=abc; other=1'), 'abc');
  assert.equal(cookieValue('not_ax_workbench=abc'), null);
  assert.equal(cookieValue(null), null);
});
