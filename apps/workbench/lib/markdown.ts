/*
 * A small Markdown reader for assistant replies. Replies are untrusted, so this never
 * produces HTML: it returns a plain tree that components render as React elements,
 * which escape every string. Raw HTML in a reply is kept as visible text, and links
 * are returned with their target so the renderer can show it instead of following it.
 *
 * Supported: paragraphs, ATX headings, fenced code, bullet and numbered lists (with
 * nesting by indentation), block quotes, horizontal rules, pipe tables, and inline
 * code, strong, emphasis and links. Anything else stays as text. Pure and bounded, so
 * the unit tests cover it and a hostile reply cannot make it work without limit.
 */

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'link'; c: Inline[]; href: string };

export interface ListItem {
  depth: number;
  c: Inline[];
}

export type Align = 'left' | 'center' | 'right' | null;

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: 1 | 2 | 3 | 4 | 5 | 6; c: Inline[] }
  | { t: 'code'; lang: string; v: string }
  | { t: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { t: 'quote'; c: Block[] }
  | { t: 'hr' }
  | { t: 'table'; head: Inline[][]; align: Align[]; rows: Inline[][][] };

/** Longer text is not parsed; the caller shows it as plain text. */
export const MAX_MARKDOWN_LENGTH = 200_000;
const MAX_INLINE_DEPTH = 8;
const MAX_QUOTE_DEPTH = 4;
const MAX_TABLE_COLUMNS = 32;

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const BULLET = /^([ \t]*)[-*+][ \t]+(.*)$/;
const ORDERED = /^([ \t]*)(\d{1,9})[.)][ \t]+(.*)$/;
const QUOTE = /^ {0,3}>[ \t]?(.*)$/;
const TABLE_DIVIDER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

function indentWidth(space: string): number {
  return [...space].reduce((width, char) => width + (char === '\t' ? 4 : 1), 0);
}

function isBlank(line: string): boolean {
  return line.trim() === '';
}

function splitRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  let inCode = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === '\\' && text[index + 1] === '|') {
      cell += '|';
      index += 1;
    } else if (char === '`') {
      inCode = !inCode;
      cell += char;
    } else if (char === '|' && !inCode) {
      cells.push(cell.trim());
      cell = '';
    } else {
      cell += char;
    }
  }
  cells.push(cell.trim());
  return cells.slice(0, MAX_TABLE_COLUMNS);
}

function startsBlock(line: string): boolean {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || BULLET.test(line) || ORDERED.test(line) || QUOTE.test(line);
}

/* ------------------------------------------------------------------ inline */

function closing(text: string, from: number, marker: string): number {
  let index = text.indexOf(marker, from);
  while (index !== -1) {
    // A closer may not follow whitespace, and may not be escaped.
    if (index > from && !/\s/.test(text[index - 1]!) && text[index - 1] !== '\\') return index;
    index = text.indexOf(marker, index + 1);
  }
  return -1;
}

function isWordChar(char: string | undefined): boolean {
  return char !== undefined && /[\p{L}\p{N}]/u.test(char);
}

export function parseInline(text: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let plain = '';
  const flush = () => {
    if (plain) out.push({ t: 'text', v: plain });
    plain = '';
  };
  if (depth >= MAX_INLINE_DEPTH) return [{ t: 'text', v: text }];

  // Once a search from some position finds no closer, no search from a later position
  // can; remembering that keeps unclosed markers linear instead of quadratic.
  const exhausted = new Set<string>();
  const find = (key: string, search: () => number): number => {
    if (exhausted.has(key)) return -1;
    const found = search();
    if (found === -1) exhausted.add(key);
    return found;
  };

  let index = 0;
  while (index < text.length) {
    const char = text[index]!;
    const next = text[index + 1];

    if (char === '\\' && next !== undefined && /[!-/:-@[-`{-~]/.test(next)) {
      plain += next;
      index += 2;
      continue;
    }

    if (char === '`') {
      let run = 1;
      while (text[index + run] === '`') run += 1;
      const fence = '`'.repeat(run);
      const end = find(`code${run}`, () => text.indexOf(fence, index + run));
      if (end !== -1 && text[end + run] !== '`') {
        flush();
        let code = text.slice(index + run, end);
        if (code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '') code = code.slice(1, -1);
        out.push({ t: 'code', v: code });
        index = end + run;
        continue;
      }
      plain += fence;
      index += run;
      continue;
    }

    if ((char === '*' || char === '_') && next === char && text[index + 2] !== undefined && !/\s/.test(text[index + 2]!)) {
      const marker = char + char;
      const end = find(marker, () => closing(text, index + 2, marker));
      if (end !== -1 && (char === '*' || !isWordChar(text[end + 2]))) {
        flush();
        out.push({ t: 'strong', c: parseInline(text.slice(index + 2, end), depth + 1) });
        index = end + 2;
        continue;
      }
    }

    if ((char === '*' || char === '_') && next !== undefined && next !== char && !/\s/.test(next)) {
      // Underscores inside words (snake_case) are not emphasis.
      if (char === '*' || !isWordChar(text[index - 1])) {
        let end = find(char, () => closing(text, index + 1, char));
        while (end !== -1 && text[end + 1] === char) end = closing(text, end + 2, char);
        if (end !== -1 && (char === '*' || !isWordChar(text[end + 1]))) {
          flush();
          out.push({ t: 'em', c: parseInline(text.slice(index + 1, end), depth + 1) });
          index = end + 1;
          continue;
        }
      }
    }

    if (char === '[') {
      const close = find('](', () => text.indexOf('](', index + 1));
      if (close !== -1 && !text.slice(index + 1, close).includes('\n')) {
        const end = text.indexOf(')', close + 2);
        const href = end === -1 ? '' : text.slice(close + 2, end).trim();
        if (end !== -1 && href !== '' && !/\s/.test(href)) {
          flush();
          out.push({ t: 'link', c: parseInline(text.slice(index + 1, close), depth + 1), href });
          index = end + 1;
          continue;
        }
      }
    }

    plain += char;
    index += 1;
  }
  flush();
  return out;
}

/* ------------------------------------------------------------------- blocks */

function parseLines(lines: string[], quoteDepth: number): Block[] {
  const blocks: Block[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index]!;

    if (isBlank(line)) {
      index += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1]!;
      const body: string[] = [];
      index += 1;
      while (index < lines.length) {
        const current = lines[index]!;
        const trimmed = current.trimStart();
        if (trimmed.startsWith(marker[0]!.repeat(marker.length)) && trimmed.replace(new RegExp(`^\\${marker[0]}+`), '').trim() === '') break;
        body.push(current);
        index += 1;
      }
      index += 1; // the closing fence, or past the end when the reply never closed it
      blocks.push({ t: 'code', lang: fence[2]!.slice(0, 32), v: body.join('\n') });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ t: 'h', level: heading[1]!.length as 1 | 2 | 3 | 4 | 5 | 6, c: parseInline(heading[2] ?? '') });
      index += 1;
      continue;
    }

    if (RULE.test(line)) {
      blocks.push({ t: 'hr' });
      index += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const inner: string[] = [];
      while (index < lines.length && QUOTE.test(lines[index]!)) {
        inner.push(QUOTE.exec(lines[index]!)![1]!);
        index += 1;
      }
      blocks.push(quoteDepth >= MAX_QUOTE_DEPTH
        ? { t: 'p', c: [{ t: 'text', v: inner.join('\n') }] }
        : { t: 'quote', c: parseLines(inner, quoteDepth + 1) });
      continue;
    }

    const bullet = BULLET.exec(line);
    const ordered = ORDERED.exec(line);
    if (bullet || ordered) {
      const isOrdered = !bullet;
      const base = indentWidth((bullet ?? ordered)![1]!);
      const items: ListItem[] = [];
      const start = ordered ? Number(ordered[2]) : 1;
      while (index < lines.length) {
        const current = lines[index]!;
        const asBullet = BULLET.exec(current);
        const asOrdered = ORDERED.exec(current);
        const item = asBullet ?? asOrdered;
        if (item) {
          const indent = indentWidth(item[1]!);
          // A marker of the other kind at the list's own level starts a new list.
          if (indent <= base && Boolean(asOrdered) !== isOrdered) break;
          const depth = Math.min(Math.max(0, Math.floor((indent - base) / 2)), 3);
          items.push({ depth, c: parseInline(asBullet ? asBullet[2]! : asOrdered![3]!) });
          index += 1;
          continue;
        }
        if (isBlank(current)) {
          // A blank line ends the list unless another item follows it.
          const following = lines[index + 1];
          if (following !== undefined && (BULLET.test(following) || ORDERED.test(following))) {
            index += 1;
            continue;
          }
          break;
        }
        if (/^[ \t]+\S/.test(current) && items.length > 0 && !startsBlock(current.trimStart())) {
          // An indented continuation line belongs to the item above it.
          const last = items[items.length - 1]!;
          last.c = [...last.c, { t: 'text', v: ' ' }, ...parseInline(current.trim())];
          index += 1;
          continue;
        }
        break;
      }
      blocks.push({ t: 'list', ordered: isOrdered, start, items });
      continue;
    }

    if (line.includes('|') && index + 1 < lines.length && TABLE_DIVIDER.test(lines[index + 1]!) && lines[index + 1]!.includes('-')) {
      const head = splitRow(line);
      const align: Align[] = splitRow(lines[index + 1]!).map(cell => {
        const left = cell.startsWith(':');
        const right = cell.endsWith(':');
        return left && right ? 'center' : right ? 'right' : left ? 'left' : null;
      });
      index += 2;
      const rows: Inline[][][] = [];
      while (index < lines.length && !isBlank(lines[index]!) && lines[index]!.includes('|')) {
        const cells = splitRow(lines[index]!);
        rows.push(head.map((_, column) => parseInline(cells[column] ?? '')));
        index += 1;
      }
      blocks.push({ t: 'table', head: head.map(cell => parseInline(cell)), align: head.map((_, column) => align[column] ?? null), rows });
      continue;
    }

    const paragraph: string[] = [line.trim()];
    index += 1;
    while (index < lines.length && !isBlank(lines[index]!) && !startsBlock(lines[index]!)) {
      paragraph.push(lines[index]!.trim());
      index += 1;
    }
    blocks.push({ t: 'p', c: parseInline(paragraph.join('\n')) });
  }
  return blocks;
}

export function parseMarkdown(text: string): Block[] {
  if (text.length > MAX_MARKDOWN_LENGTH) return [{ t: 'p', c: [{ t: 'text', v: text }] }];
  return parseLines(text.replace(/\r\n?/g, '\n').split('\n'), 0);
}

/** The text of inline content without its formatting, for labels and comparisons. */
export function inlineText(content: Inline[]): string {
  return content.map(node => (node.t === 'text' || node.t === 'code' ? node.v : inlineText(node.c))).join('');
}
