/*
 * How pasted task text becomes a task: shared by Home's composer and anything else
 * that captures a task from free text.
 */
const TITLE_LIMIT = 200;

/**
 * Splits pasted task text: the first non-empty line is the title, everything after it
 * the description. A first line too long for a title is shortened, and kept whole in
 * the description so nothing pasted is lost.
 */
export function splitCapture(text: string): { title: string; description: string } {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const first = lines.findIndex(line => line.trim() !== '');
  if (first === -1) return { title: '', description: '' };
  const line = lines[first]!.replace(/\s+/g, ' ').trim();
  const rest = lines.slice(first + 1).join('\n').trim();
  if (line.length <= TITLE_LIMIT) return { title: line, description: rest };
  return { title: `${line.slice(0, TITLE_LIMIT - 1).trimEnd()}…`, description: [line, rest].filter(Boolean).join('\n\n') };
}
