import { homedir } from 'node:os';
import { mkdir, open, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { GLOBAL_SKILL, GLOBAL_SKILL_PATH } from './global-skill.js';

/**
 * Installing the `/ax-init` skill into a person's own Claude configuration.
 *
 * This writes outside any repository, into a directory the person may have spent
 * time arranging, so the rules are stricter than for adoption. Nothing is written
 * unless asked. A file already there is never replaced by default: if its contents
 * match, there is nothing to do, and if they differ, that is reported so the person
 * can decide, because the difference might be theirs.
 *
 * The configuration directory is resolved from the environment and passed in rather
 * than read at the point of writing, so the path logic can be tested without going
 * anywhere near a developer's real \`~/.claude\`.
 */

export type SkillState =
  /** Nothing is there. */
  | 'absent'
  /** Exactly the text this version installs. */
  | 'current'
  /** Something else is there, which might be the person's own work. */
  | 'differs';

export type InstallOutcome = 'written' | 'unchanged' | 'kept' | 'replaced' | 'failed';

export interface SkillPlan {
  /** Absolute path the skill would occupy. */
  file: string;
  state: SkillState;
  contents: string;
}

export interface InstallResult {
  file: string;
  outcome: InstallOutcome;
  /** Stable error category. OS messages can contain private paths. */
  code?: string;
}

/**
 * Where this client keeps its configuration.
 *
 * `CLAUDE_CONFIG_DIR` wins when set, because a person who moved their configuration
 * meant it. A relative value is resolved against the current directory rather than
 * being used as-is, so the result is always somewhere nameable.
 */
export function claudeConfigDirectory(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): string {
  const configured = env['CLAUDE_CONFIG_DIR'];
  if (configured && configured.trim().length > 0) {
    return isAbsolute(configured) ? configured : resolve(configured);
  }
  return join(home, '.claude');
}

/** The absolute path the global skill occupies under a configuration directory. */
export function globalSkillFile(configDirectory: string): string {
  return join(configDirectory, ...GLOBAL_SKILL_PATH.split('/'));
}

/** Reads what is currently installed, without changing it. */
export async function planGlobalSkill(configDirectory: string): Promise<SkillPlan> {
  const file = globalSkillFile(configDirectory);
  let state: SkillState = 'absent';
  try {
    const existing = await readFile(file, 'utf8');
    state = existing === GLOBAL_SKILL ? 'current' : 'differs';
  } catch {
    state = 'absent';
  }
  return { file, state, contents: GLOBAL_SKILL };
}

export interface InstallOptions {
  /** Replace a file whose contents differ. The caller must have been told to. */
  force?: boolean;
}

/**
 * Writes the skill. A new file is created exclusively, so a file that appears
 * between planning and writing is reported rather than quietly replaced.
 */
export async function installGlobalSkill(
  plan: SkillPlan,
  options: InstallOptions = {},
): Promise<InstallResult> {
  if (plan.state === 'current') return { file: plan.file, outcome: 'unchanged' };
  if (plan.state === 'differs' && !options.force) return { file: plan.file, outcome: 'kept' };

  try {
    await mkdir(dirname(plan.file), { recursive: true });
    if (plan.state === 'differs') {
      await writeFile(plan.file, plan.contents, 'utf8');
      return { file: plan.file, outcome: 'replaced' };
    }
    const handle = await open(plan.file, 'wx');
    try {
      await handle.writeFile(plan.contents, 'utf8');
    } finally {
      await handle.close();
    }
    return { file: plan.file, outcome: 'written' };
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
      ? error.code
      : 'write-error';
    // A file created in the gap between planning and writing is kept, not replaced.
    if (code === 'EEXIST') return { file: plan.file, outcome: 'kept' };
    return { file: plan.file, outcome: 'failed', code };
  }
}
