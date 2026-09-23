import { createHash } from 'node:crypto';

/**
 * The shapes a delivery value may take, checked before it goes anywhere near a process.
 *
 * Every value here is passed to git or gh as one element of an argument vector, so
 * none of them can become shell syntax however it is written. These checks exist for
 * the layer below that: a branch named `--force` is an *option* to git even with no
 * shell involved, a path beginning `:(` is pathspec magic, and a message line that
 * starts a trailer changes what a commit claims. Each validator states what it
 * accepts, and anything else is refused with a stable code.
 */

export type ValueIssue =
  | 'empty'
  | 'too-long'
  | 'control-character'
  | 'leading-dash'
  | 'invalid-branch'
  | 'reserved-branch'
  | 'branch-prefix-required'
  | 'invalid-remote'
  | 'invalid-sha'
  | 'invalid-target'
  | 'invalid-slug'
  | 'absolute-path'
  | 'path-traversal'
  | 'git-directory'
  | 'pathspec-magic'
  | 'secret-path'
  | 'subject-too-long'
  | 'invalid-name';

export type Checked<T> = { ok: true; value: T } | { ok: false; issue: ValueIssue };

const ok = <T>(value: T): Checked<T> => ({ ok: true, value });
const no = <T>(issue: ValueIssue): Checked<T> => ({ ok: false, issue });

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
// eslint-disable-next-line no-control-regex
const CONTROL_EXCEPT_NEWLINE = /[\u0000-\u0009\u000b-\u001f\u007f]/;

/**
 * Prefixes a working branch must carry.
 *
 * Requiring one makes a working branch recognisable by name, and it keeps every
 * branch AX creates out of the names teams use for long-lived lines.
 */
export const BRANCH_PREFIXES = [
  'feat', 'fix', 'chore', 'docs', 'refactor', 'test', 'perf', 'build', 'ci', 'style', 'hotfix', 'ax',
] as const;

/** Names that are long-lived lines in some team's workflow, and never a working branch. */
export const RESERVED_BRANCHES = [
  'main', 'master', 'trunk', 'develop', 'development', 'dev', 'staging', 'production', 'prod',
  'release', 'head',
] as const;

/**
 * A git branch name, following `git check-ref-format --branch` and narrower.
 *
 * Only ASCII letters, digits, `.`, `_`, `-` and `/` are accepted, so there is no
 * character whose meaning differs between git, a terminal, and a filesystem.
 */
export function checkBranchName(name: string): Checked<string> {
  if (name.length === 0) return no('empty');
  if (name.length > 128) return no('too-long');
  if (CONTROL.test(name)) return no('control-character');
  if (name.startsWith('-')) return no('leading-dash');
  if (!/^[A-Za-z0-9._/-]+$/.test(name)) return no('invalid-branch');
  if (name.includes('..') || name.includes('//') || name.includes('@{')) return no('invalid-branch');
  if (name.endsWith('/') || name.endsWith('.') || name.endsWith('.lock')) return no('invalid-branch');
  if (name.split('/').some(part => part.length === 0 || part.startsWith('.'))) return no('invalid-branch');
  if (name === '@' || name.toUpperCase() === 'HEAD') return no('reserved-branch');
  return ok(name);
}

/** Whether a name is one teams keep for a long-lived line, compared case-insensitively. */
export function isReservedBranch(name: string): boolean {
  return (RESERVED_BRANCHES as readonly string[]).includes(name.toLowerCase());
}

/** A branch AX may create and push: a valid name, prefixed, and not reserved. */
export function checkWorkingBranch(name: string): Checked<string> {
  const base = checkBranchName(name);
  if (!base.ok) return base;
  if (isReservedBranch(name)) return no('reserved-branch');
  const [prefix, ...rest] = name.split('/');
  if (rest.length === 0 || !(BRANCH_PREFIXES as readonly string[]).includes(prefix ?? '')) {
    return no('branch-prefix-required');
  }
  return ok(name);
}

export function checkRemoteName(name: string): Checked<string> {
  if (name.length === 0) return no('empty');
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name) ? ok(name) : no('invalid-remote');
}

export function checkSha(value: string): Checked<string> {
  return /^[0-9a-f]{40}$/.test(value) ? ok(value) : no('invalid-sha');
}

export function checkTargetId(value: string): Checked<string> {
  return /^[a-z][a-z0-9-]{0,63}$/.test(value) ? ok(value) : no('invalid-target');
}

/** `owner/name` as GitHub spells it. */
export function checkSlug(value: string): Checked<string> {
  return /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(value) && !value.includes('..')
    ? ok(value)
    : no('invalid-slug');
}

/** A person's name for an approval record. One printable line. */
export function checkApprover(value: string): Checked<string> {
  const trimmed = value.trim();
  if (trimmed.length === 0) return no('empty');
  if (trimmed.length > 96) return no('too-long');
  if (CONTROL.test(trimmed)) return no('control-character');
  return ok(trimmed);
}

/**
 * A commit message: a subject line of at most 100 characters, and an optional body.
 *
 * Newlines are allowed because a body needs them; every other control character is
 * refused. The message reaches git on stdin, never as an argument, so its contents
 * cannot be read as an option.
 */
export function checkCommitMessage(message: string): Checked<string> {
  const normalized = message.replace(/\r\n/g, '\n').trim();
  if (normalized.length === 0) return no('empty');
  if (normalized.length > 5000) return no('too-long');
  if (CONTROL_EXCEPT_NEWLINE.test(normalized)) return no('control-character');
  const subject = normalized.split('\n', 1)[0] ?? '';
  if (subject.trim().length === 0) return no('empty');
  if (subject.length > 100) return no('subject-too-long');
  return ok(normalized);
}

/** A pull request title: one printable line. */
export function checkTitle(title: string): Checked<string> {
  const trimmed = title.trim();
  if (trimmed.length === 0) return no('empty');
  if (trimmed.length > 200) return no('too-long');
  if (CONTROL.test(trimmed)) return no('control-character');
  return ok(trimmed);
}

/** A pull request body: may be empty, may span lines, bounded. */
export function checkBody(body: string): Checked<string> {
  const normalized = body.replace(/\r\n/g, '\n');
  if (normalized.length > 20000) return no('too-long');
  if (CONTROL_EXCEPT_NEWLINE.test(normalized)) return no('control-character');
  return ok(normalized);
}

/**
 * Paths that are never staged, whatever the request says.
 *
 * Broader than the inventory's guard on purpose: discovery only looks names up, while
 * staging publishes contents to a remote. `.env` and every `.env.*` are refused,
 * including examples, because a sample file is exactly where a real value gets pasted
 * by mistake; committing one stays a decision a person makes with git directly.
 */
const SECRET_PATH = new RegExp([
  '(^|/)\\.env(\\.[^/]*)?$',
  '\\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk|asc|gpg|crt|cer|der|csr)$',
  '(^|/)id_(rsa|dsa|ecdsa|ed25519)[^/]*$',
  '(^|/)[^/]*credentials?[^/]*$',
  '(^|/)secrets?(/|$)',
  '(^|/)\\.ssh(/|$)',
  '(^|/)\\.aws(/|$)',
  '(^|/)\\.gnupg(/|$)',
  '(^|/)\\.(npmrc|pypirc|netrc|git-credentials|htpasswd)$',
  '(^|/)\\.docker/config\\.json$',
  '(^|/)\\.vercel(/|$)',
  '(^|/)service-account[^/]*\\.json$',
].join('|'), 'i');

export function isSecretPath(path: string): boolean {
  return SECRET_PATH.test(path);
}

/**
 * A repository-relative path as a person would type it, normalized to forward slashes.
 *
 * This is the textual check. Containment — that the path, once symlinks are followed,
 * still lands inside the repository — needs the filesystem and is done by the Git
 * delivery planner, which refuses anything this accepts but the disk contradicts.
 */
export function checkRepositoryPath(input: string, platform: NodeJS.Platform = process.platform): Checked<string> {
  if (input.length === 0) return no('empty');
  if (input.length > 512) return no('too-long');
  if (CONTROL.test(input)) return no('control-character');
  const slashed = platform === 'win32' ? input.replace(/\\/g, '/') : input;
  if (slashed.includes('\\')) return no('invalid-name');
  if (slashed.startsWith('/') || /^[A-Za-z]:/.test(slashed)) return no('absolute-path');
  if (slashed.startsWith(':')) return no('pathspec-magic');
  if (slashed.startsWith('-')) return no('leading-dash');
  const parts = slashed.split('/').filter(part => part !== '' && part !== '.');
  if (parts.length === 0) return no('empty');
  if (parts.some(part => part === '..')) return no('path-traversal');
  if (parts[0]?.toLowerCase() === '.git') return no('git-directory');
  const normalized = parts.join('/');
  if (isSecretPath(normalized)) return no('secret-path');
  return ok(normalized);
}

/**
 * A short, stable digest of what a plan will do.
 *
 * A person approves what they were shown. The digest is how the executor proves the
 * plan it is about to carry out is that same plan: it is recomputed from fresh state
 * immediately before anything mutates, and any difference — another commit, another
 * file, another target — produces a different digest and a refusal. Keys are sorted
 * so the digest depends on content, never on the order a caller built an object in.
 */
export function planDigest(value: unknown): string {
  return createHash('sha256').update(canonical(value), 'utf8').digest('hex').slice(0, 16);
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
}

/** Human wording for an issue code, shared by every delivery command. */
export const VALUE_ISSUE_TEXT: Readonly<Record<ValueIssue, string>> = {
  empty: 'is empty',
  'too-long': 'is too long',
  'control-character': 'contains a control character',
  'leading-dash': 'starts with "-", which a program would read as an option',
  'invalid-branch': 'is not a valid branch name',
  'reserved-branch': 'is a reserved long-lived branch name',
  'branch-prefix-required': `must start with one of ${BRANCH_PREFIXES.map(prefix => `${prefix}/`).join(', ')}`,
  'invalid-remote': 'is not a valid remote name',
  'invalid-sha': 'is not a full 40-character commit SHA',
  'invalid-target': 'is not a valid target identifier',
  'invalid-slug': 'is not an owner/name repository',
  'absolute-path': 'is absolute; paths are relative to the repository root',
  'path-traversal': 'leaves the repository through ".."',
  'git-directory': 'is inside .git',
  'pathspec-magic': 'starts with ":", which git reads as pathspec magic',
  'secret-path': 'looks like a secret, key, or credential file and is never staged by AX',
  'subject-too-long': 'has a subject line longer than 100 characters',
  'invalid-name': 'contains a character that is not allowed',
};
