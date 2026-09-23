import { parseArgs, type ArgSpec } from './args.js';
import { COMMAND_HELP, writeHelp, writeVersion } from './help.js';
import { EXIT, type ExitCode, type Io } from './io.js';
import { ci } from './commands/ci.js';
import { claudeSkill } from './commands/claude-skill.js';
import { deploy } from './commands/deploy.js';
import { doctor } from './commands/doctor.js';
import { git } from './commands/git.js';
import { init } from './commands/init.js';
import { migrate } from './commands/migrate.js';
import { policy } from './commands/policy.js';
import { pr } from './commands/pr.js';
import { quality } from './commands/quality.js';
import { validate } from './commands/validate.js';
import type { ParsedArgs } from './args.js';

/**
 * Command dispatch, kept apart from the process entry point.
 *
 * `run` takes its output and returns its exit code rather than writing to the real
 * streams and calling `process.exit`, so the whole surface — help text, exit codes,
 * flag rejection — is testable in-process without spawning a child.
 */

type Handler = (io: Io, args: ParsedArgs) => ExitCode | Promise<ExitCode>;

interface Command {
  spec: ArgSpec;
  handler: Handler;
}

const DECLARATION_ARG: ArgSpec = { maxPositionals: 1 };

const COMMANDS: Record<string, Command> = {
  init: {
    spec: { booleans: ['--write'], values: ['--profile', '--name'], maxPositionals: 1 },
    handler: init,
  },
  doctor: { spec: DECLARATION_ARG, handler: doctor },
  migrate: {
    spec: { booleans: ['--write'], maxPositionals: 1 },
    handler: migrate,
  },
  validate: { spec: DECLARATION_ARG, handler: validate },
  quality: {
    spec: { booleans: ['--execute'], maxPositionals: 1 },
    handler: quality,
  },
  policy: { spec: { maxPositionals: 0 }, handler: io => policy(io) },
  git: {
    spec: {
      booleans: ['--execute', '--no-push'],
      values: ['--branch', '--message', '--plan', '--remote', '--default-branch'],
      lists: ['--file'],
      maxPositionals: 1,
    },
    handler: git,
  },
  pr: {
    spec: {
      booleans: ['--execute'],
      values: ['--title', '--body', '--base', '--head', '--commit', '--remote', '--plan', '--approved-by'],
      maxPositionals: 1,
    },
    handler: pr,
  },
  ci: {
    spec: { values: ['--commit', '--branch', '--remote'], maxPositionals: 1 },
    handler: ci,
  },
  deploy: {
    spec: {
      booleans: ['--execute'],
      values: ['--target', '--commit', '--plan', '--approved-by'],
      maxPositionals: 1,
    },
    handler: deploy,
  },
  'claude-skill': {
    spec: { booleans: ['--write', '--force'], values: ['--config-dir'], maxPositionals: 0 },
    handler: claudeSkill,
  },
};

const HELP_FLAGS = new Set(['--help', '-h']);
const VERSION_FLAGS = new Set(['--version', '-v']);

/**
 * A usage failure and the help that explains it belong on the same stream, so a
 * caller piping stdout into something else still sees both, and never mistakes the
 * help text for the command's output.
 */
function usageError(io: Io, message: string, command?: string): ExitCode {
  const toStderr: Io = { out: line => io.err(line), err: line => io.err(line) };
  toStderr.err(message);
  toStderr.err('');
  writeHelp(toStderr, command);
  return EXIT.usage;
}

export async function run(argv: readonly string[], io: Io): Promise<ExitCode> {
  const [name, ...rest] = argv;

  if (name === undefined || HELP_FLAGS.has(name)) {
    writeHelp(io);
    return EXIT.ok;
  }
  if (VERSION_FLAGS.has(name)) {
    writeVersion(io);
    return EXIT.ok;
  }

  const command = COMMANDS[name];
  if (!command) {
    return usageError(io, `Unknown command "${name}".`);
  }

  // `ax init --help` must describe init, not run it against the current directory.
  if (rest.some(argument => HELP_FLAGS.has(argument))) {
    writeHelp(io, name in COMMAND_HELP ? name : undefined);
    return EXIT.ok;
  }

  const parsed = parseArgs(rest, command.spec);
  if (!parsed.ok) return usageError(io, parsed.message, name);

  return command.handler(io, parsed.args);
}
