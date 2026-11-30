import assert from 'node:assert/strict';
import test from 'node:test';
import { workflow } from '@ax-harness/core';
import { formatWhen, shortPath } from '../lib/format';
import { groupIndexOf, groupOf, PHASE_GROUPS } from '../lib/phase-groups';

test('every lifecycle state belongs to exactly one working phase, in lifecycle order', () => {
  const grouped = PHASE_GROUPS.flatMap(group => group.states);
  assert.deepEqual(grouped, workflow.states.map(state => state.id));
  for (const state of workflow.states) assert.ok(groupOf(state.id), `${state.id} has a group`);
  assert.equal(groupIndexOf('not-a-state'), -1);
});

test('groups never go backwards as the lifecycle moves forward', () => {
  const indexes = workflow.states.map(state => groupIndexOf(state.id));
  for (let i = 1; i < indexes.length; i += 1) assert.ok(indexes[i]! >= indexes[i - 1]!);
});

test('paths are shortened from the middle and short ones are left alone', () => {
  assert.equal(shortPath('C:\\Users\\me\\AppData\\Local\\repos\\orders'), 'C:\\Users\\…\\repos\\orders');
  assert.equal(shortPath('/home/me/work/projects/orders'), '/home/…/projects/orders');
  assert.equal(shortPath('C:\\work\\orders'), 'C:\\work\\orders');
});

test('timestamps are compact and locale independent; bad input is returned as is', () => {
  assert.match(formatWhen('2026-11-30T07:50:13.000Z'), /^2026-11-30 \d{2}:\d{2}$/);
  assert.equal(formatWhen('not a date'), 'not a date');
});
