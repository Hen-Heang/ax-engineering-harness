import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { verificationPlan } from '../lib/server/verification';

test('verification previews declared checks and reports missing and invalid configuration', async t => {
  // Registered roots are canonical, so the fixture is too: on macOS tmpdir() is a symlink.
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ax-verification-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dataHome = join(tmpdir(), 'ax-verification-test-data');
  assert.deepEqual(await verificationPlan(root, dataHome), {
    ok: false, message: 'No quality declaration at .ax/project.yaml.',
  });
  await mkdir(join(root, '.ax'));
  const file = join(root, '.ax', 'project.yaml');
  await writeFile(file, 'project: [');
  assert.equal((await verificationPlan(root, dataHome)).ok, false);
  await copyFile(new URL('../../../.ax/project.yaml', import.meta.url), file);
  await writeFile(join(root, 'package.json'), '{"name":"verification-fixture"}');
  const plan = await verificationPlan(root, dataHome);
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.ok(plan.gates.some(gate => gate.command === 'npm test' && gate.commandSource === 'project'));
  assert.ok(plan.gates.some(gate => gate.readiness === 'manual'));
});
