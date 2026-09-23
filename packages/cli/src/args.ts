/**
 * A deliberately small argument parser.
 *
 * Each command declares exactly the flags it accepts, so an unrecognised flag is a
 * usage error rather than something silently ignored. That matters more here than
 * flag richness: `ax quality --excute` must not quietly print a plan and let someone
 * believe the gates ran.
 */

export interface ArgSpec {
  /** Flags that take no value, written `--name`. */
  booleans?: readonly string[];
  /** Flags that take a value, written `--name value` or `--name=value`. */
  values?: readonly string[];
  /** Flags that take a value and may repeat, such as `--file a --file b`. */
  lists?: readonly string[];
  /** How many bare arguments the command accepts. */
  maxPositionals: number;
}

export interface ParsedArgs {
  has(flag: string): boolean;
  value(flag: string): string | undefined;
  /** Every value of a repeatable flag, in the order given. */
  list(flag: string): readonly string[];
  positionals: readonly string[];
}

export type ParseResult =
  | { ok: true; args: ParsedArgs }
  | { ok: false; message: string };

function split(token: string): { flag: string; inline?: string } {
  const index = token.indexOf('=');
  return index === -1
    ? { flag: token }
    : { flag: token.slice(0, index), inline: token.slice(index + 1) };
}

/**
 * Whether the token after a value flag is really the next option rather than its value.
 *
 * A value may begin with a dash — a pull request body that opens with a Markdown list
 * reads "- added upload" — so a leading dash alone is not evidence. A known flag is,
 * and so is anything shaped like a single option word (`-x`, `--excute`), because
 * taking a mistyped flag as a commit message would be a guess about intent.
 */
function looksLikeOption(token: string, spec: ArgSpec): boolean {
  const { flag } = split(token);
  const known = [...(spec.booleans ?? []), ...(spec.values ?? []), ...(spec.lists ?? []), '--help', '-h'];
  return known.includes(flag) || /^--?[A-Za-z][\w-]*(=\S*)?$/.test(token);
}

export function parseArgs(argv: readonly string[], spec: ArgSpec): ParseResult {
  const booleans = new Set(spec.booleans ?? []);
  const values = new Set(spec.values ?? []);
  const seenBooleans = new Set<string>();
  const lists = new Set(spec.lists ?? []);
  const seenValues = new Map<string, string>();
  const seenLists = new Map<string, string[]>();
  const positionals: string[] = [];

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index] ?? '';

    if (!token.startsWith('-')) {
      positionals.push(token);
      continue;
    }

    const { flag, inline } = split(token);

    if (booleans.has(flag)) {
      if (inline !== undefined) return { ok: false, message: `${flag} takes no value.` };
      seenBooleans.add(flag);
      continue;
    }

    if (values.has(flag) || lists.has(flag)) {
      const given = inline ?? argv[index + 1];
      if (given === undefined || (inline === undefined && looksLikeOption(given, spec))) {
        return { ok: false, message: `${flag} needs a value.` };
      }
      if (inline === undefined) index += 1;
      if (lists.has(flag)) {
        seenLists.set(flag, [...(seenLists.get(flag) ?? []), given]);
        continue;
      }
      // A second value would silently replace the first, which is a guess about intent.
      if (seenValues.has(flag)) return { ok: false, message: `${flag} was given more than once.` };
      seenValues.set(flag, given);
      continue;
    }

    return { ok: false, message: `Unknown option ${flag}.` };
  }

  if (positionals.length > spec.maxPositionals) {
    const allowed = spec.maxPositionals === 0
      ? 'takes no arguments'
      : `takes at most ${spec.maxPositionals} argument${spec.maxPositionals === 1 ? '' : 's'}`;
    return { ok: false, message: `This command ${allowed}.` };
  }

  return {
    ok: true,
    args: {
      has: flag => seenBooleans.has(flag),
      value: flag => seenValues.get(flag),
      list: flag => seenLists.get(flag) ?? [],
      positionals,
    },
  };
}
