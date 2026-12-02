import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkInputValues, EMPTY_VALUE, getSkill, MAX_INPUT_VALUE_LENGTH, MAX_TEMPLATE_INPUTS, parseTemplate, renderTemplate, skillIds, skillTemplate,
  templateHash,
} from '../index.js';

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
    [source.replace('{{task.title}}', '{{input.Bad-Name}}'), 'template.input'],
    [source.replace('{{task.title}}', '{{input.}}'), 'template.input'],
    [source.replace('phase: implement', 'phase: implement\ntags: ok, Not OK'), 'template.tag'],
    [source.replace('phase: implement', 'phase: implement\ntags: a,b,c,d,e,f,g,h,i'), 'template.tags'],
    [source + Array.from({ length: MAX_TEMPLATE_INPUTS + 1 }, (_, i) => `{{input.v${i}}}`).join(' '), 'template.inputs'],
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

const general = [
  '---',
  'id: explain-error',
  'title: Explain an error',
  'tags: bug, logs, bug',
  '---',
  'In {{project.name}}, explain this error from {{input.file}}:',
  '{{ input.error_log }}',
  'Then suggest where to look in {{input.file}}.',
].join('\n');

test('phase is optional, tags are kept once each, and blanks are listed in order', () => {
  const parsed = parseTemplate(general);
  assert.ok(parsed.valid, JSON.stringify(!parsed.valid && parsed.issues));
  assert.equal(parsed.template.phase, null);
  assert.deepEqual(parsed.template.tags, ['bug', 'logs']);
  assert.deepEqual(parsed.template.inputs, ['file', 'error_log']);
  assert.deepEqual(parsed.template.variables, ['project.name']);
  const blankPhase = parseTemplate(general.replace('tags:', 'phase:\ntags:'));
  assert.ok(blankPhase.valid);
  assert.equal(blankPhase.template.phase, null);
});

test('existing templates parse unchanged, with no tags and no blanks', () => {
  const parsed = parseTemplate(source);
  assert.ok(parsed.valid);
  assert.deepEqual(parsed.template.tags, []);
  assert.deepEqual(parsed.template.inputs, []);
  for (const id of skillIds) assert.deepEqual(skillTemplate(getSkill(id)!).inputs, []);
});

test('blanks are filled from inputs; empty or absent ones are missing and stay visible', () => {
  const parsed = parseTemplate(general);
  assert.ok(parsed.valid);
  const filled = renderTemplate(parsed.template, { 'project.name': 'orders' }, { file: 'OrderService.java', error_log: 'NPE at line 42' });
  assert.deepEqual(filled.missing, []);
  assert.match(filled.text, /^In orders, explain this error from OrderService\.java:$/m);
  assert.match(filled.text, /^NPE at line 42$/m);
  assert.match(filled.text, /in OrderService\.java\.$/m, 'a blank used twice is filled both times');

  const partial = renderTemplate(parsed.template, { 'project.name': 'orders' }, { file: '   ' });
  assert.deepEqual([...partial.missing].sort(), ['input.error_log', 'input.file']);
  assert.deepEqual(partial.empty, [], 'an empty blank is missing, never sent as (none recorded)');
  assert.match(partial.text, /\{\{input\.file\}\}/);
});

test('a blank value is inserted literally, never re-expanded', () => {
  const parsed = parseTemplate(general);
  assert.ok(parsed.valid);
  const rendered = renderTemplate(parsed.template, { 'project.name': 'p' }, { file: '{{input.error_log}} $& $1', error_log: 'x' });
  assert.match(rendered.text, /from \{\{input\.error_log\}\} \$& \$1:$/m);
  assert.deepEqual(rendered.missing, []);
});

test('blank values from a request are checked before use', () => {
  assert.deepEqual(checkInputValues(undefined), { ok: true, values: {} });
  const good = checkInputValues({ file: 'a.ts', error_log: '' });
  assert.ok(good.ok);
  assert.equal(good.values['file'], 'a.ts');
  assert.equal(Object.getPrototypeOf(good.values), null);
  const refused: unknown[] = [
    'text', ['a'], { 'Bad-Name': 'x' }, JSON.parse('{"__proto__": "x"}'), { file: 3 },
    { file: 'x'.repeat(MAX_INPUT_VALUE_LENGTH + 1) },
    Object.fromEntries(Array.from({ length: MAX_TEMPLATE_INPUTS + 1 }, (_, i) => [`v${i}`, 'x'])),
  ];
  for (const bad of refused) assert.ok(!checkInputValues(bad).ok, `expected ${JSON.stringify(bad)?.slice(0, 60)} to be refused`);
  const ownOnly = renderTemplate({ body: '{{input.constructor}}' }, {}, {});
  assert.deepEqual(ownOnly.missing, ['input.constructor'], 'inherited properties are not values');
});
