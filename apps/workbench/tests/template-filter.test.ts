import assert from 'node:assert/strict';
import test from 'node:test';
import type { TemplateSummary } from '../lib/client/types';
import { ANY_PHASE, ANY_PHASE_TITLE, filterTemplates, inputLabel, NO_FILTER, templatePhases, versionLabel } from '../lib/template-filter';

const template = (id: string, phase: string, builtIn: boolean, extra: Partial<TemplateSummary> = {}): TemplateSummary => ({
  id, title: id.replace(/-/g, ' '), phase, phaseTitle: phase === 'plan' ? 'Plan' : phase === 'review' ? 'Review' : 'Investigate', skill: builtIn ? id : null, builtIn, description: '', hash: `${id}0123456789abcdef`, variables: [], inputs: [], tags: [], ...extra,
});

const all = [
  template('investigate', 'investigate', true, { description: 'Read the code before changing it.' }),
  template('plan-feature', 'plan', true),
  template('backend-review', 'review', true, { title: 'Backend review' }),
  template('security-review', 'review', true, { title: 'Security review' }),
  template('my-sql-check', 'review', false, { title: 'My SQL check', description: 'Look for unbounded queries.' }),
];

test('no filter keeps every template, in order', () => {
  assert.deepEqual(filterTemplates(all, NO_FILTER).map(item => item.id), all.map(item => item.id));
});

test('search matches every word across title, id, description, skill and phase', () => {
  assert.deepEqual(filterTemplates(all, { ...NO_FILTER, query: 'review' }).map(item => item.id), ['backend-review', 'security-review', 'my-sql-check']);
  assert.deepEqual(filterTemplates(all, { ...NO_FILTER, query: 'SECURITY review' }).map(item => item.id), ['security-review']);
  assert.deepEqual(filterTemplates(all, { ...NO_FILTER, query: 'unbounded' }).map(item => item.id), ['my-sql-check']);
  assert.deepEqual(filterTemplates(all, { ...NO_FILTER, query: 'before changing' }).map(item => item.id), ['investigate']);
  assert.deepEqual(filterTemplates(all, { ...NO_FILTER, query: 'nothing like it' }), []);
});

test('phase and source filters combine with the search', () => {
  assert.deepEqual(filterTemplates(all, { ...NO_FILTER, phase: 'review', source: 'yours' }).map(item => item.id), ['my-sql-check']);
  assert.deepEqual(filterTemplates(all, { query: 'review', phase: 'review', source: 'built-in' }).map(item => item.id), ['backend-review', 'security-review']);
  assert.deepEqual(filterTemplates(all, { ...NO_FILTER, phase: 'plan' }).map(item => item.id), ['plan-feature']);
});

test('phases are listed once in the order they appear; versions are short hashes', () => {
  assert.deepEqual(templatePhases(all), [{ id: 'investigate', title: 'Investigate' }, { id: 'plan', title: 'Plan' }, { id: 'review', title: 'Review' }]);
  assert.equal(versionLabel('abcdef0123456789'), 'abcdef01');
});

test('tags and blank names are searchable, and a template without a phase is listed under Any phase', () => {
  const mine = template('explain-error', ANY_PHASE, false, {
    title: 'Explain an error', phaseTitle: ANY_PHASE_TITLE, tags: ['bug', 'logs'], inputs: ['error_log'],
  });
  const withMine = [...all, mine];
  assert.deepEqual(filterTemplates(withMine, { ...NO_FILTER, query: '#bug' }).map(item => item.id), ['explain-error']);
  assert.deepEqual(filterTemplates(withMine, { ...NO_FILTER, query: 'error_log' }).map(item => item.id), ['explain-error']);
  assert.deepEqual(filterTemplates(withMine, { ...NO_FILTER, phase: ANY_PHASE }).map(item => item.id), ['explain-error']);
  assert.deepEqual(templatePhases(withMine).at(-1), { id: ANY_PHASE, title: ANY_PHASE_TITLE });
  assert.equal(inputLabel('error_log'), 'error log');
});
