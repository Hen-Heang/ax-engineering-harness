import assert from 'node:assert/strict';
import test from 'node:test';
import { EMPTY_VALUE, getSkill, parseTemplate, renderTemplate, skillIds, skillTemplate, templateHash } from '../index.js';

const source = [
  '---',
  'id: bounded-task',
  'title: One bounded development task',
  'phase: implement',
  'skill: implement-feature',
  '---',
  'Goal: {{task.title}}',
  'Context: {{ task.description }}',
  'Checks:',
  '{{task.acceptanceChecks}}',
].join('\n');

test('a template parses with its fields, variables and a content hash', () => {
  const parsed = parseTemplate(source);
  assert.ok(parsed.valid, JSON.stringify(!parsed.valid && parsed.issues));
  assert.equal(parsed.template.id, 'bounded-task');
  assert.equal(parsed.template.phase, 'implement');
  assert.equal(parsed.template.skill, 'implement-feature');
  assert.equal(parsed.template.builtIn, false);
  assert.deepEqual(parsed.template.variables.sort(), ['task.acceptanceChecks', 'task.description', 'task.title']);
  assert.equal(parsed.template.hash, templateHash(source));
  assert.match(parsed.template.hash, /^[0-9a-f]{64}$/);
});

test('CRLF sources parse the same as LF', () => {
  const parsed = parseTemplate(source.replace(/\n/g, '\r\n'));
  assert.ok(parsed.valid);
  assert.equal(parsed.template.hash, templateHash(source));
});

test('malformed templates are refused with a reason', () => {
  const cases: [string, string][] = [
    ['no front matter\n{{task.title}}', 'template.front_matter'],
    ['---\nid: x\ntitle: t\nphase: plan\n', 'template.front_matter'],
    [source.replace('id: bounded-task', 'id: ../escape'), 'template.id'],
    [source.replace('phase: implement', 'phase: ship-it'), 'template.phase'],
    [source.replace('skill: implement-feature', 'skill: hack'), 'template.skill'],
    [source.replace('{{task.title}}', '{{env.SECRET}}'), 'template.variable'],
    [source.replace('title: One', 'owner: me\ntitle: One'), 'template.field'],
    [`${source.split('---\n').slice(0, 2).join('---\n')}---\n   `, 'template.body'],
    [source + '\u0007', 'template.control'],
    [source + 'x'.repeat(33 * 1024), 'template.size'],
  ];
  for (const [text, code] of cases) {
    const parsed = parseTemplate(text);
    assert.ok(!parsed.valid, `expected ${code} to be refused`);
    assert.ok(parsed.issues.some(issue => issue.code === code), `${code}: ${JSON.stringify(parsed.issues)}`);
  }
});

test('rendering fills values, marks empty ones, and reports missing ones', () => {
  const parsed = parseTemplate(source);
  assert.ok(parsed.valid);
  const rendered = renderTemplate(parsed.template, { 'task.title': 'Add cancellation', 'task.description': '' });
  assert.match(rendered.text, /^Goal: Add cancellation$/m);
  assert.match(rendered.text, new RegExp(`^Context: ${EMPTY_VALUE.replace(/[()]/g, '\\$&')}$`, 'm'));
  assert.deepEqual(rendered.empty, ['task.description']);
  assert.deepEqual(rendered.missing, ['task.acceptanceChecks']);
  assert.match(rendered.text, /\{\{task\.acceptanceChecks\}\}/, 'a missing value is left visible, not guessed');
});

test('a value is inserted literally, never re-expanded', () => {
  const parsed = parseTemplate(source);
  assert.ok(parsed.valid);
  const rendered = renderTemplate(parsed.template, {
    'task.title': '{{task.description}} $& $1', 'task.description': 'd', 'task.acceptanceChecks': 'c',
  });
  assert.match(rendered.text, /^Goal: \{\{task\.description\}\} \$& \$1$/m);
  assert.deepEqual(rendered.missing, []);
});

test('every harness skill yields a valid built-in template that follows its steps', () => {
  for (const id of skillIds) {
    const skill = getSkill(id)!;
    const template = skillTemplate(skill);
    assert.equal(template.id, id);
    assert.equal(template.builtIn, true);
    assert.equal(template.skill, id);
    for (const step of skill.steps) assert.ok(template.body.includes(step), `${id} omits a step`);
    assert.ok(template.variables.includes('task.title'));
  }
  assert.equal(skillTemplate(getSkill('plan-feature')!).phase, 'plan');
  assert.equal(skillTemplate(getSkill('investigate')!).phase, 'investigate');
});
