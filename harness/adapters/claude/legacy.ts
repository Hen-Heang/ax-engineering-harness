import { createHash } from 'node:crypto';
import { mkdir, open, readdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { dirname, join } from 'node:path';
import { claudeEntrypoint } from './pack.js';
import { ADDED_SKILLS, projectSkillContents } from './skills.js';

/**
 * Moving a workspace generated before the commands were namespaced.
 *
 * Projects adopted by an earlier version carry `.claude/skills/develop/`,
 * `verify/`, `debug/` and the rest — generic names in a namespace AX does not own.
 * Renaming them in the generator fixes new adoptions and does nothing for the ones
 * already out there, which would keep the old commands alongside the new.
 *
 * The rule this module exists to enforce is that a matching filename is not proof
 * of authorship. `.claude/skills/debug/SKILL.md` might be the file AX wrote, or it
 * might be a procedure somebody spent an afternoon on that happens to live at the
 * path AX once used. So nothing moves on the strength of its name: a file migrates
 * only when its contents hash to a version this project actually generated, and
 * anything else is reported as customized and left exactly where it is.
 *
 * Planning and applying are separate, as everywhere else here, so the removals are
 * visible before any of them happens.
 */

/** A generated command that moved, and where it moved to. */
export interface SkillRename {
  from: string;
  to: string;
}

/** The rename this migration performs, in the order a report should list it. */
export const CLAUDE_SKILL_RENAMES: readonly SkillRename[] = [
  { from: 'dev-plan', to: 'ax-plan' },
  { from: 'develop', to: 'ax-dev' },
  { from: 'debug', to: 'ax-debug' },
  { from: 'code-review', to: 'ax-review' },
  { from: 'ui-review', to: 'ax-ui-review' },
  { from: 'verify', to: 'ax-verify' },
];

/**
 * SHA-256 of every `SKILL.md` a released version of AX has generated for a given
 * command directory, newest first.
 *
 * A digest is the smallest thing that can answer "did we write this": it is inert
 * data, it cannot drift out of step with prose the way a second copy of the text
 * would, and it fails closed — an unrecognised file is preserved rather than moved.
 * Each release that changes a generated skill appends its digest here rather than
 * replacing one, so a project that skipped a version can still be recognised.
 *
 * The entries below are the files generated up to and including 0.1.0, before the
 * commands were namespaced.
 */
const GENERATED_DIGESTS: Readonly<Record<string, readonly string[]>> = {
  'dev-plan': ['18af24874dc3bb17f30583bec348a8158621bccc51ab163a109c807982d38a23'],
  develop: ['c3a48ae68e1fe1969121527e20823b8c1c46baab5cac3c176fe6c364e71a8768'],
  debug: ['c5173425ff586bb5fa92f99dc0e33274c22ba4dcf3a9600154c81adb3bd851ee'],
  'code-review': ['f1c00187bf29a9d08129ed8e45aa093ce0acd35664dac7f71642ff020c6348a5'],
  'ui-review': ['fd4ef21ef05da8ea91770d351a7e125d624a3a21876172a3f42d050d38abd482'],
  verify: ['80a4f717b89c12059018e0f07870c37ecc2e14f8b976c2f95ddd02fa8dbf7e0a'],
  'ax-task': [
    // 0.2.0, before its hand-off named the delivery commands.
    '09c7b48bb26db964c41f243a65259ee33383e2d1624c251ccef3a7fe95f2735b',
    // 0.1.0.
    '99343536df03a5ffd34550692a8b7eca396f62ed3e2f59f51ce14f3c45c5b4da',
  ],
};

/**
 * The `.claude/CLAUDE.md` generated up to and including 0.1.0.
 *
 * Frozen: it is a record of what an older version wrote, so it is never edited to
 * match the current one. It is a template rather than a digest because the text
 * carries the project's own name and profile, which no fixed hash could cover.
 */
const LEGACY_ENTRYPOINT = (name: string, profile: string) => `# ${name} — Claude Code workspace

Read the repository root [AGENTS.md](../AGENTS.md) first. It is the vendor-neutral
contract for this project. Then load only the task-relevant context from
\`.ax/context/\` and inspect the source before editing.

Profile: \`${profile}\` (Experimental)

## Session flow

1. Locate the requested feature and read its direct dependencies.
2. State a small plan when more than one file is involved.
3. Make the smallest compatible change.
4. Run the narrowest useful checks, then broader checks when justified.
5. Report changed files, actual commands and results, failures, and unrun checks.

Do not claim that an unrun check passed. Do not start unrelated agents, tools,
migrations, deployments, or database work merely because they are described here.

## Commands

For one complete piece of work, \`/ax-task\` runs the whole cycle in order.
The individual stages are available on their own:

| Command | Use it for |
| --- | --- |
| \`/dev-plan\` | Turning a request into a bounded plan, changing nothing |
| \`/develop\` | Implementing a change |
| \`/debug\` | Diagnosing a failure before editing |
| \`/code-review\` | Reviewing a diff |
| \`/ui-review\` | Reviewing an interface change |
| \`/verify\` | Running this project's declared quality gates |

## Useful surfaces

- Rules: [base](rules/base-rule.md), [security](rules/security.md), [verification](rules/verification.md), and [UI](rules/ui.md).
- Roles: [investigator](agents/investigator.md), [planner](agents/planner.md), [developer](agents/developer.md), [backend](agents/backend.md), [frontend](agents/frontend.md), [reviewer](agents/reviewer.md), and [qa](agents/qa.md).
- Project metadata: [config/project.yaml](config/project.yaml).

These files are instructions for a human or an assistant. They do not grant
permissions by themselves; the Harness declaration and explicit user direction
remain authoritative, and an instruction is not an operating-system boundary.
`;

/**
 * The `.claude/CLAUDE.md` generated by 0.2.0, whose command table ended at `/ax-verify`.
 *
 * Frozen for the same reason as the one above: it records what a released version
 * wrote, so a workspace that version generated is recognised and brought forward.
 */
const ENTRYPOINT_0_2_0 = (name: string, profile: string) => `# ${name} — Claude Code workspace

Read the repository root [AGENTS.md](../AGENTS.md) first. It is the vendor-neutral
contract for this project. Then load only the task-relevant context from
\`.ax/context/\` and inspect the source before editing.

\`.ax/context/\` holds one optional document per project area — architecture, domain,
frontend, backend, database, testing, operations — with whichever of them this
project has written. They are starting points maintained by people, not a substitute
for reading the code: a document may be incomplete, may be out of date, and may say
\`unknown\` outright. Treat what it says as a claim to check against the repository,
and correct it when a task proves it wrong.

Profile: \`${profile}\` (Experimental)

## Session flow

1. Locate the requested feature and read its direct dependencies.
2. State a small plan when more than one file is involved.
3. Make the smallest compatible change.
4. Run the narrowest useful checks, then broader checks when justified.
5. Report changed files, actual commands and results, failures, and unrun checks.

Do not claim that an unrun check passed. Do not start unrelated agents, tools,
migrations, deployments, or database work merely because they are described here.

## Commands

Every AX command is prefixed \`ax-\`, so a command that belongs to this harness is
distinguishable from one belonging to the client or to anything else installed.

\`/ax-task\` is the default: it runs the whole cycle in order for one complete piece
of work. Reach for a single stage when that is all you want.

| Command | Purpose |
| --- | --- |
| \`/ax-task\` | Complete AX development cycle |
| \`/ax-plan\` | Create a bounded implementation plan |
| \`/ax-dev\` | Implement a requested change |
| \`/ax-debug\` | Diagnose and fix a bug |
| \`/ax-review\` | Review a code diff |
| \`/ax-ui-review\` | Review frontend/UI changes |
| \`/ax-verify\` | Run AX quality verification |

## Useful surfaces

- Rules: [base](rules/base-rule.md), [security](rules/security.md), [verification](rules/verification.md), and [UI](rules/ui.md).
- Roles: [investigator](agents/investigator.md), [planner](agents/planner.md), [developer](agents/developer.md), [backend](agents/backend.md), [frontend](agents/frontend.md), [reviewer](agents/reviewer.md), and [qa](agents/qa.md).
- Project metadata: [config/project.yaml](config/project.yaml).

These files are instructions for a human or an assistant. They do not grant
permissions by themselves; the Harness declaration and explicit user direction
remain authoritative, and an instruction is not an operating-system boundary.
`;

export type MigrationStatus =
  /** A recognised generated file at the old path. Write the new one, remove the old. */
  | 'rename'
  /** A recognised older version already at the right path. Replace it in place. */
  | 'rewrite'
  /** Already exactly what this version generates. Nothing to do. */
  | 'current'
  /** Present, but not a version AX generated. Preserved; a person must decide. */
  | 'customized'
  /** The destination holds something else, so moving would overwrite it. */
  | 'blocked'
  /** A command this version generates is missing. Write it; nothing is replaced. */
  | 'add';

export interface MigrationItem {
  /** What this concerns, as a person would name it: a command, or a file. */
  label: string;
  status: MigrationStatus;
  /** Path this version owns, relative to the project root. */
  target: string;
  /** Legacy path to remove once the target exists. */
  source?: string;
  /** Text to write. Absent when the target already holds it. */
  contents?: string;
  /** Why this item has the status it does. */
  detail: string;
}

export interface MigrationPlan {
  root: string;
  /** False when there is no `.claude/` workspace here at all. */
  adopted: boolean;
  /** Namespaced command directories that exist, so a report states what it found. */
  present: string[];
  items: MigrationItem[];
}

export type MigrationOutcome = 'migrated' | 'removed-legacy' | 'skipped' | 'failed';

export interface MigrationResult {
  label: string;
  outcome: MigrationOutcome;
  target: string;
  /** Stable error category. OS messages can contain private paths. */
  code?: string;
}

/**
 * Line endings are not evidence of anything.
 *
 * AX writes these files with `\n`, but a workspace that was committed and cloned
 * again on Windows comes back with `\r\n` and is byte-for-byte a different file.
 * Refusing to recognise it would be safe and useless: every command would be
 * reported as customized on exactly the machines this most often happens on. What
 * is being proved is authorship of the content, so the comparison normalises first.
 */
const normalize = (text: string): string => text.replace(/\r\n/g, '\n');

/** Equal as content, whatever the line endings. */
const same = (a: string, b: string): boolean => normalize(a) === normalize(b);

const digest = (text: string): string =>
  createHash('sha256').update(normalize(text), 'utf8').digest('hex');

/** True when this text is one AX is known to have generated for that command. */
function generatedByAx(command: string, text: string): boolean {
  const current = projectSkillContents.get(command);
  if (current !== undefined && same(text, current)) return true;
  return (GENERATED_DIGESTS[command] ?? []).includes(digest(text));
}

async function read(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return null;
  }
}

const skillPath = (command: string) => `.claude/skills/${command}/SKILL.md`;

/** Only items worth acting on or reporting; a command nobody has is not one. */
async function renameItems(root: string): Promise<MigrationItem[]> {
  const items: MigrationItem[] = [];

  for (const { from, to } of CLAUDE_SKILL_RENAMES) {
    const sourcePath = skillPath(from);
    const targetPath = skillPath(to);
    const existing = await read(join(root, sourcePath));
    if (existing === null) continue;

    const replacement = projectSkillContents.get(to);
    if (replacement === undefined) continue;

    if (!generatedByAx(from, existing)) {
      items.push({
        label: `/${from}`,
        status: 'customized',
        target: targetPath,
        source: sourcePath,
        detail: `legacy skill customized; manual migration required. Move what you want into /${to} yourself.`,
      });
      continue;
    }

    const occupant = await read(join(root, targetPath));
    if (occupant === null) {
      items.push({
        label: `/${from}`,
        status: 'rename',
        target: targetPath,
        source: sourcePath,
        contents: replacement,
        detail: `unchanged AX skill; becomes /${to}`,
      });
    } else if (same(occupant, replacement)) {
      // Half-migrated already. The new command is in place, so the old copy is the
      // only thing left, and it is provably ours.
      items.push({
        label: `/${from}`,
        status: 'rename',
        target: targetPath,
        source: sourcePath,
        detail: `/${to} is already in place; only the legacy copy remains`,
      });
    } else {
      items.push({
        label: `/${from}`,
        status: 'blocked',
        target: targetPath,
        source: sourcePath,
        detail: `/${to} already exists and differs from this version; both were left alone`,
      });
    }
  }

  return items;
}

/**
 * `/ax-task` keeps its name, and still needs migrating: its body tells the assistant
 * to follow `/dev-plan` and `/verify`, which will not exist once the rest has moved.
 */
async function axTaskItem(root: string): Promise<MigrationItem | null> {
  const path = skillPath('ax-task');
  const existing = await read(join(root, path));
  if (existing === null) return null;

  const replacement = projectSkillContents.get('ax-task');
  if (replacement === undefined) return null;
  if (same(existing, replacement)) {
    return { label: '/ax-task', status: 'current', target: path, detail: 'already this version' };
  }
  if (!generatedByAx('ax-task', existing)) {
    return {
      label: '/ax-task',
      status: 'customized',
      target: path,
      detail: 'customized; manual migration required. Its stage references still name the old commands.',
    };
  }
  return {
    label: '/ax-task',
    status: 'rewrite',
    target: path,
    contents: replacement,
    detail: 'unchanged AX skill; its stage references are rewritten to the ax- commands',
  };
}

const HEADING = /^# (.+) — Claude Code workspace\n/;
const PROFILE = /^Profile: `([^`]+)` \(Experimental\)$/m;

/** The entrypoint carries the command table, so a stale one still lists `/develop`. */
async function entrypointItem(root: string): Promise<MigrationItem | null> {
  const path = '.claude/CLAUDE.md';
  const existing = await read(join(root, path));
  if (existing === null) return null;

  // Parsed from the normalised text: a carriage return would otherwise sit between
  // the heading and its newline and defeat both patterns.
  const canonical = normalize(existing);
  const name = HEADING.exec(canonical)?.[1];
  const profile = PROFILE.exec(canonical)?.[1];
  const unrecognised: MigrationItem = {
    label: path,
    status: 'customized',
    target: path,
    detail: 'customized; manual migration required. Its command table still names the old commands.',
  };
  if (name === undefined || profile === undefined) return unrecognised;

  const replacement = claudeEntrypoint(name, profile);
  if (same(existing, replacement)) {
    return { label: path, status: 'current', target: path, detail: 'already this version' };
  }
  const generated = [LEGACY_ENTRYPOINT(name, profile), ENTRYPOINT_0_2_0(name, profile)];
  if (!generated.some(version => same(existing, version))) return unrecognised;
  return {
    label: path,
    status: 'rewrite',
    target: path,
    contents: replacement,
    detail: 'unchanged AX entrypoint; its command table is rewritten',
  };
}

/**
 * Commands a newer version generates that this workspace does not have yet.
 *
 * Only a missing file is added. A file already at the path is somebody's, whatever
 * it says, so one that differs from this version is reported and never replaced.
 */
async function addedItems(root: string): Promise<MigrationItem[]> {
  const items: MigrationItem[] = [];
  for (const command of ADDED_SKILLS) {
    const path = skillPath(command);
    const contents = projectSkillContents.get(command);
    if (contents === undefined) continue;
    const existing = await read(join(root, path));
    if (existing === null) {
      items.push({ label: `/${command}`, status: 'add', target: path, contents, detail: `missing AX skill; would add ${path}` });
    } else if (!same(existing, contents)) {
      items.push({ label: `/${command}`, status: 'customized', target: path, detail: 'present and not this version; left exactly as it is' });
    }
  }
  return items;
}

/** Reads a workspace and reports what migrating it would do. Writes nothing. */
export async function planClaudeMigration(root: string): Promise<MigrationPlan> {
  const items = await renameItems(root);
  const task = await axTaskItem(root);
  const entry = await entrypointItem(root);

  /*
   * A command directory counts as a workspace on its own. Somebody who deleted their
   * entrypoint still has commands AX generated, and telling them there is nothing
   * here while `.claude/skills/develop/` sits on disk would be plainly wrong.
   */
  const present = await namespacedCommands(root);
  const adopted = items.length > 0 || present.length > 0
    || (await read(join(root, '.claude', 'CLAUDE.md'))) !== null
    || (await read(join(root, '.claude', 'settings.json'))) !== null;

  // A command is only added to a workspace that exists; `ax init` creates new ones.
  if (adopted) items.push(...await addedItems(root));

  /*
   * `/ax-task` and the entrypoint are only worth reporting when something else is
   * moving. On their own, "already this version" is noise on every healthy project.
   */
  const moving = items.some(item => item.status !== 'current');
  for (const item of [task, entry]) {
    if (!item) continue;
    if (item.status === 'current' && !moving) continue;
    items.push(item);
  }

  return { root, adopted, present, items };
}

/**
 * The namespaced commands actually on disk.
 *
 * A diagnostic that says "AX skills: available" without looking would be stating
 * something it never checked, which is the one thing this project's reports may not
 * do. A directory is counted only when it holds the file that makes it a command.
 */
async function namespacedCommands(root: string): Promise<string[]> {
  const base = join(root, '.claude', 'skills');
  let entries: Dirent[];
  try {
    entries = await readdir(base, { withFileTypes: true });
  } catch {
    return [];
  }

  const found: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('ax-')) continue;
    if ((await read(join(base, entry.name, 'SKILL.md'))) !== null) found.push(entry.name);
  }
  return found.sort();
}

/** The legacy commands present in a plan, for a diagnostic that only reports them. */
export function legacyCommands(plan: MigrationPlan): SkillRename[] {
  const present = new Set(plan.items.map(item => item.label));
  return CLAUDE_SKILL_RENAMES.filter(rename => present.has(`/${rename.from}`));
}

/** True when nothing would be written or removed. */
export function migrationSettled(plan: MigrationPlan): boolean {
  return plan.items.every(item => item.status === 'current' || item.status === 'customized'
    || item.status === 'blocked');
}

async function removeLegacy(root: string, source: string): Promise<void> {
  const file = join(root, source);
  await rm(file);
  // The directory only existed to hold that one command. If anything else is in
  // there it is not ours, and rmdir refuses rather than taking it with us.
  try {
    await rmdir(dirname(file));
  } catch {
    /* not empty, or already gone */
  }
}

/**
 * Applies a plan.
 *
 * Only `rename` and `rewrite` do anything. A customized or blocked item is skipped
 * and reported, so a run that preserves somebody's work still says it happened.
 */
export async function applyClaudeMigration(plan: MigrationPlan): Promise<MigrationResult[]> {
  const results: MigrationResult[] = [];

  for (const item of plan.items) {
    if (item.status !== 'rename' && item.status !== 'rewrite' && item.status !== 'add') {
      results.push({ label: item.label, outcome: 'skipped', target: item.target });
      continue;
    }
    try {
      if (item.contents !== undefined) {
        const file = join(plan.root, item.target);
        await mkdir(dirname(file), { recursive: true });
        if (item.status === 'rename' || item.status === 'add') {
          /*
           * The plan saw nothing at this path. A file that appeared since is not
           * ours to replace, so the exclusive flag refuses and the legacy copy is
           * left where it is rather than being removed after a failed move.
           */
          const handle = await open(file, 'wx');
          try {
            await handle.writeFile(item.contents, 'utf8');
          } finally {
            await handle.close();
          }
        } else {
          await writeFile(file, item.contents, 'utf8');
        }
      }
      if (item.source !== undefined) await removeLegacy(plan.root, item.source);
      results.push({
        label: item.label,
        outcome: item.contents === undefined ? 'removed-legacy' : 'migrated',
        target: item.target,
      });
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'write-error';
      results.push({ label: item.label, outcome: 'failed', target: item.target, code });
    }
  }

  return results;
}
