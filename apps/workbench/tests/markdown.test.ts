import assert from 'node:assert/strict';
import test from 'node:test';
import { inlineText, MAX_MARKDOWN_LENGTH, parseInline, parseMarkdown } from '../lib/markdown';

test('paragraphs, headings, rules and quotes', () => {
  assert.deepEqual(parseMarkdown('# Findings\n\nFirst line\nsecond line\n\n---\n\n> quoted **text**'), [
    { t: 'h', level: 1, c: [{ t: 'text', v: 'Findings' }] },
    { t: 'p', c: [{ t: 'text', v: 'First line\nsecond line' }] },
    { t: 'hr' },
    { t: 'quote', c: [{ t: 'p', c: [{ t: 'text', v: 'quoted ' }, { t: 'strong', c: [{ t: 'text', v: 'text' }] }] }] },
  ]);
});

test('fenced code keeps its text exactly, including Markdown and HTML inside it', () => {
  const blocks = parseMarkdown('Before\n```java\n@Valid **not bold** <b>x</b>\n  indented\n```\nAfter');
  assert.deepEqual(blocks, [
    { t: 'p', c: [{ t: 'text', v: 'Before' }] },
    { t: 'code', lang: 'java', v: '@Valid **not bold** <b>x</b>\n  indented' },
    { t: 'p', c: [{ t: 'text', v: 'After' }] },
  ]);
  // An unclosed fence runs to the end instead of swallowing nothing or failing.
  assert.deepEqual(parseMarkdown('```\nstreaming…'), [{ t: 'code', lang: '', v: 'streaming…' }]);
});

test('lists: bullets, numbers with their start, nesting and continuation lines', () => {
  const [bullets] = parseMarkdown('- one\n  more of one\n  - nested\n- two');
  assert.equal(bullets?.t, 'list');
  if (bullets?.t !== 'list') return;
  assert.equal(bullets.ordered, false);
  assert.deepEqual(bullets.items.map(item => [item.depth, inlineText(item.c)]), [[0, 'one more of one'], [1, 'nested'], [0, 'two']]);

  const [numbers] = parseMarkdown('3. third\n4. fourth\n\n5. fifth');
  assert.ok(numbers?.t === 'list' && numbers.ordered && numbers.start === 3);
  if (numbers?.t !== 'list') return;
  assert.equal(numbers.items.length, 3, 'a blank line between items keeps one list');

  assert.deepEqual(parseMarkdown('1. step\n- note').map(block => block.t === 'list' && block.ordered), [true, false]);
});

test('pipe tables with alignment, escaped pipes and pipes in code', () => {
  const [table] = parseMarkdown('| Gate | Result |\n|:-----|------:|\n| `a|b` | pass \\| ok |\n| build |');
  assert.equal(table?.t, 'table');
  if (table?.t !== 'table') return;
  assert.deepEqual(table.align, ['left', 'right']);
  assert.deepEqual(table.head.map(inlineText), ['Gate', 'Result']);
  assert.deepEqual(table.rows.map(row => row.map(inlineText)), [['a|b', 'pass | ok'], ['build', '']]);
});

test('inline code, strong, emphasis and escapes', () => {
  assert.deepEqual(parseInline('Use `@Valid` and **bold _inner_** or *em*, not snake_case_name or 2 * 3 * 4. \\*literal\\*'), [
    { t: 'text', v: 'Use ' },
    { t: 'code', v: '@Valid' },
    { t: 'text', v: ' and ' },
    { t: 'strong', c: [{ t: 'text', v: 'bold ' }, { t: 'em', c: [{ t: 'text', v: 'inner' }] }] },
    { t: 'text', v: ' or ' },
    { t: 'em', c: [{ t: 'text', v: 'em' }] },
    { t: 'text', v: ', not snake_case_name or 2 * 3 * 4. *literal*' },
  ]);
  assert.deepEqual(parseInline('``code with ` tick``'), [{ t: 'code', v: 'code with ` tick' }]);
  assert.deepEqual(parseInline('unclosed `tick and **star'), [{ t: 'text', v: 'unclosed `tick and **star' }]);
});

test('links keep their target as data; nothing is turned into markup', () => {
  assert.deepEqual(parseInline('See [the docs](https://example.com/a) now'), [
    { t: 'text', v: 'See ' },
    { t: 'link', c: [{ t: 'text', v: 'the docs' }], href: 'https://example.com/a' },
    { t: 'text', v: ' now' },
  ]);
  // A script URL is just a string in the tree; the renderer never makes it a link.
  const [script] = parseInline('[click](javascript:alert(1))');
  assert.equal(script?.t, 'link');
  assert.equal(script?.t === 'link' && script.href, 'javascript:alert(1');
  // Raw HTML stays text.
  assert.deepEqual(parseMarkdown('<img src=x onerror=alert(1)> <script>bad()</script>'), [
    { t: 'p', c: [{ t: 'text', v: '<img src=x onerror=alert(1)> <script>bad()</script>' }] },
  ]);
});

test('hostile input is bounded', () => {
  const deep = '*'.repeat(5000) + 'x' + '*'.repeat(5000);
  assert.ok(Array.isArray(parseInline(deep)));
  const quotes = '>'.repeat(50) + ' deep';
  assert.ok(Array.isArray(parseMarkdown(quotes)));
  const huge = 'a'.repeat(MAX_MARKDOWN_LENGTH + 1);
  assert.deepEqual(parseMarkdown(huge), [{ t: 'p', c: [{ t: 'text', v: huge }] }]);
  const started = Date.now();
  parseMarkdown(Array.from({ length: 4000 }, (_, index) => `- item ${index} with \`code\` and **bold**`).join('\n'));
  assert.ok(Date.now() - started < 1000, 'a long list parses quickly');
  // Unclosed markers by the hundred thousand stay linear.
  for (const unit of ['[', '`', '**a ', '_a ', '*a ']) {
    const text = unit.repeat(Math.floor(150_000 / unit.length));
    const begun = Date.now();
    const shown = inlineText(parseInline(text));
    assert.ok(shown.length <= text.length && shown.replace(/[*_`[]/g, '') === text.replace(/[*_`[]/g, ''), 'only markers are consumed');
    assert.ok(Date.now() - begun < 1000, `unclosed ${JSON.stringify(unit)} parses quickly`);
  }
});
