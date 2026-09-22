/**
 * Line breaking for reports whose value is in the detail.
 *
 * An inventory says what it looked for as well as what it found, and an undeclared
 * area lists every path behind it. Both are deliberately long. Run off the right
 * edge of a terminal they become unreadable, which would waste exactly the part that
 * lets a reader check a finding rather than trust it.
 */

/** Wraps on spaces. A single word longer than `width` is left whole rather than cut. */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(' ')) {
    if (current === '') current = word;
    else if (current.length + 1 + word.length <= width) current += ` ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current !== '') lines.push(current);
  return lines;
}
