import { resolve } from 'node:path';
import { claudeConfigDirectory, installGlobalSkill, planGlobalSkill } from '@ax-harness/core';
import { EXIT, type ExitCode, type Io } from '../io.js';
import { invocation } from '../invocation.js';
import type { ParsedArgs } from '../args.js';

/**
 * Installing the `/ax-init` skill into the person's own Claude configuration.
 *
 * The skill text is owned by the harness repository and copied from there, so the
 * installer script does not carry a second copy of it that could drift. Like `init`,
 * this previews by default: it is writing outside any repository, into a directory
 * somebody may have arranged themselves.
 */
export async function claudeSkill(io: Io, args: ParsedArgs): Promise<ExitCode> {
  const write = args.has('--write');
  const force = args.has('--force');
  const home = args.value('--config-dir');
  const directory = home ? resolve(home) : claudeConfigDirectory();
  const self = invocation();

  const plan = await planGlobalSkill(directory);

  io.out('AX Claude skill');
  io.out('');
  io.out(`Config directory: ${directory}`);
  io.out(`Skill file: ${plan.file}`);

  const described: Record<typeof plan.state, string> = {
    absent: 'not installed',
    current: 'installed and up to date',
    differs: 'installed, and its contents differ from this version',
  };
  io.out(`State: ${described[plan.state]}`);

  if (!write) {
    io.out('');
    if (plan.state === 'current') {
      io.out('Nothing to do.');
    } else if (plan.state === 'differs') {
      io.out('Nothing was written. The file already there was not read as yours or ours —');
      io.out(`it simply differs. Inspect it, then re-run with \`${self} claude-skill --write --force\``);
      io.out('if you want this version to replace it.');
    } else {
      io.out(`Nothing was written. Re-run with \`${self} claude-skill --write\` to install it.`);
    }
    return EXIT.ok;
  }

  const result = await installGlobalSkill(plan, force ? { force: true } : {});
  io.out('');
  switch (result.outcome) {
    case 'written':
      io.out(`Installed: ${result.file}`);
      io.out('Start Claude Code in any repository and run /ax-init.');
      return EXIT.ok;
    case 'replaced':
      io.out(`Replaced: ${result.file}`);
      return EXIT.ok;
    case 'unchanged':
      io.out('Already up to date. Nothing was written.');
      return EXIT.ok;
    case 'kept':
      io.out(`Kept the existing file: ${result.file}`);
      io.out('It was not replaced. Pass --force once you have looked at it.');
      return EXIT.ok;
    default:
      io.err(`Could not install the skill: ${result.code ?? 'write-error'}.`);
      return EXIT.failure;
  }
}
