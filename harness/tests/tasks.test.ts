import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyTaskUpdate, createTaskRecord, nextPhases, validateTaskRecord, validateWorkbenchProject, workflow,
} from '../index.js';
import type { TaskRecord } from '../index.js';

const created = new Date('2026-11-30T09:00:00.000Z');
const later = new Date('2026-11-30T10:00:00.000Z');

function newTask(): TaskRecord {
  const result = createTaskRecord(
    { id: 'task-1', projectId: 'demo', title: '  Add cancellation  ', acceptanceChecks: ['Tests pass', ' ', 'No unrelated edits'] },
    created,
  );
  assert.ok(result.valid, JSON.stringify(!result.valid && result.issues));
  return result.record;
}

test('a new task starts in the lifecycle initial state with every check unrun', () => {
  const task = newTask();
  assert.equal(task.phase, workflow.initial);
  assert.equal(task.status, 'open');
  assert.equal(task.title, 'Add cancellation');
  assert.deepEqual(task.acceptanceChecks.map(check => [check.id, check.state]), [['check-1', 'unrun'], ['check-2', 'unrun']]);
  assert.equal(task.createdAt, task.updatedAt);
});

test('a task without a title, or with an unsafe identifier, is refused', () => {
  assert.equal(createTaskRecord({ id: 'task-1', projectId: 'demo', title: '   ' }, created).valid, false);
  assert.equal(createTaskRecord({ id: '../escape', projectId: 'demo', title: 'x' }, created).valid, false);
  assert.equal(createTaskRecord({ id: 'task-1', projectId: 'Demo Project', title: 'x' }, created).valid, false);
});

test('a phase outside the lifecycle is not a valid task', () => {
  const result = validateTaskRecord({ ...newTask(), phase: 'ship-it' });
  assert.equal(result.valid, false);
  assert.ok(!result.valid && result.issues.some(issue => issue.code === 'task.unknown_phase'));
});

test('the phase moves only along transitions the lifecycle permits', () => {
  const task = newTask();
  const skipped = applyTaskUpdate(task, { phase: 'implement' }, later);
  assert.equal(skipped.valid, false);
  assert.ok(!skipped.valid && skipped.issues[0]?.code === 'task.transition_not_allowed');

  const moved = applyTaskUpdate(task, { phase: 'load-context' }, later);
  assert.ok(moved.valid);
  assert.equal(moved.record.phase, 'load-context');
  assert.equal(moved.record.updatedAt, later.toISOString());
  assert.equal(moved.record.createdAt, task.createdAt);
});

test('a failure path is a permitted move, as the lifecycle declares it', () => {
  assert.deepEqual(nextPhases('verify'), ['review', 'implement']);
  const atVerify: TaskRecord = { ...newTask(), phase: 'verify' };
  const back = applyTaskUpdate(atVerify, { phase: 'implement' }, later);
  assert.ok(back.valid);
});

test('editing checks keeps their states, numbers new ones, and refuses unknown identifiers', () => {
  const task = newTask();
  const marked = applyTaskUpdate(task, {
    acceptanceChecks: [{ id: 'check-1', text: 'Tests pass', state: 'failed' }, { id: 'check-2', text: 'No unrelated edits' }, { text: 'Docs updated' }],
  }, later);
  assert.ok(marked.valid);
  assert.deepEqual(marked.record.acceptanceChecks.map(check => [check.id, check.state]), [
    ['check-1', 'failed'], ['check-2', 'unrun'], ['check-3', 'unrun'],
  ]);

  const removed = applyTaskUpdate(marked.record, { acceptanceChecks: [{ id: 'check-3', text: 'Docs updated' }, { text: 'Another' }] }, later);
  assert.ok(removed.valid);
  assert.deepEqual(removed.record.acceptanceChecks.map(check => check.id), ['check-3', 'check-1']);

  const forged = applyTaskUpdate(task, { acceptanceChecks: [{ id: 'check-9', text: 'x', state: 'passed' }] }, later);
  assert.equal(forged.valid, false);
});

test('an update cannot change what the task is or empty its title', () => {
  const task = newTask();
  const hostile = applyTaskUpdate(task, { title: ' ', ...({ id: 'other', projectId: 'other' } as object) }, later);
  assert.equal(hostile.valid, false);
  const renamed = applyTaskUpdate(task, { ...({ id: 'other' } as object), title: 'Renamed' }, later);
  assert.ok(renamed.valid);
  assert.equal(renamed.record.id, 'task-1');
  assert.equal(renamed.record.projectId, 'demo');
});

test('descriptions keep line breaks but refuse other control characters', () => {
  const task = newTask();
  assert.ok(applyTaskUpdate(task, { description: 'line one\nline two\r\n\ttabbed' }, later).valid);
  assert.equal(applyTaskUpdate(task, { description: 'bell\u0007' }, later).valid, false);
});

test('a workbench project needs a name, a root and a safe identifier', () => {
  const project = { schemaVersion: 1, id: 'demo', name: 'Demo', root: 'C:\\work\\demo', addedAt: created.toISOString() };
  assert.ok(validateWorkbenchProject(project).valid);
  assert.equal(validateWorkbenchProject({ ...project, id: 'Demo' }).valid, false);
  assert.equal(validateWorkbenchProject({ ...project, root: '' }).valid, false);
  assert.equal(validateWorkbenchProject({ ...project, extra: true }).valid, false);
});
