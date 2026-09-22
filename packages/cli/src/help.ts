import { CLI_VERSION } from './version.js';
import type { Io } from './io.js';

/**
 * Help text lives beside the command table it describes, so a command cannot be
 * added without a line here going missing in review.
 */

export interface CommandHelp {
  /** One line for the command list. */
  summary: string;
  /** Usage and options, printed by `ax <command> --help`. */
  detail: string[];
}

export const COMMAND_HELP: Record<string, CommandHelp> = {
  init: {
    summary: 'Propose an AX adoption for a project, and apply it with --write',
    detail: [
      'Usage: ax init [options] [directory]',
      '',
      '  directory            Project root. Defaults to the current directory.',
      '',
      'Options:',
      '  --write              Create the files listed in the plan. Without it, nothing is written.',
      '  --profile <id>       Choose the profile instead of detecting one.',
      '  --name <name>        Set the project name, for a directory whose name cannot be used.',
      '',
      'An existing file is never replaced, whatever the flags say.',
    ],
  },
  doctor: {
    summary: 'Report what a project declares, what exists on disk, and what could run',
    detail: [
      'Usage: ax doctor [path/to/.ax/project.yaml]',
      '',
      '  path                 Declaration to inspect. Defaults to .ax/project.yaml.',
      '',
      'No project command is executed. Availability is a filesystem lookup, not a run.',
    ],
  },
  migrate: {
    summary: 'Rename an older Claude workspace onto the ax- commands, and apply it with --write',
    detail: [
      'Usage: ax migrate [--write] [directory]',
      '',
      '  directory            Project root. Defaults to the current directory.',
      '',
      'Options:',
      '  --write              Apply the plan. Without it, nothing is written or removed.',
      '',
      'Commands generated before 0.2.0 were named /dev-plan, /develop, /debug,',
      '/code-review, /ui-review and /verify. They are now /ax-plan, /ax-dev, /ax-debug,',
      '/ax-review, /ax-ui-review and /ax-verify.',
      '',
      'A skill moves only when its contents are a version AX generated. One that was',
      'edited is preserved, reported, and left for you to migrate by hand.',
    ],
  },
  validate: {
    summary: 'Validate a declaration, resolve its profile, and check context references',
    detail: [
      'Usage: ax validate [path/to/.ax/project.yaml]',
      '',
      '  path                 Declaration to validate. Defaults to .ax/project.yaml.',
      '',
      'Validation does not authorize command execution or tool access.',
    ],
  },
  quality: {
    summary: 'Show the quality pipeline, and run the executable gates with --execute',
    detail: [
      'Usage: ax quality [--execute] [path/to/.ax/project.yaml]',
      '',
      '  path                 Declaration to plan for. Defaults to .ax/project.yaml.',
      '',
      'Options:',
      '  --execute            Run the declared gates. Without it, no command is started.',
      '',
      'passed, failed, unavailable, and unrun are four different outcomes.',
      'An unrun gate is never reported as a pass.',
    ],
  },
  'claude-skill': {
    summary: 'Install the global /ax-init skill into your Claude Code configuration',
    detail: [
      'Usage: ax claude-skill [--write] [--force] [--config-dir <path>]',
      '',
      'Options:',
      '  --write              Install the skill. Without it, nothing is written.',
      '  --force              Replace a file whose contents differ from this version.',
      '  --config-dir <path>  Configuration directory to use instead of the detected one.',
      '',
      'The default directory is $CLAUDE_CONFIG_DIR, or ~/.claude when that is unset.',
      'A file already there is reported rather than replaced.',
    ],
  },
  policy: {
    summary: 'Print the capability matrix and say which part of it is enforced',
    detail: [
      'Usage: ax policy',
      '',
      'Declaring a capability is not the same as enforcing one. The output says which',
      'rows are checked and which are declarations nothing yet acts on.',
    ],
  },
};

export const COMMANDS = Object.keys(COMMAND_HELP);

const OPTIONS: [string, string][] = [
  ['-h, --help', 'Show this help, or help for a command'],
  ['-v, --version', 'Print the version'],
];

export function generalHelp(): string[] {
  // One column for commands and options, so the two lists read as one table.
  const width = Math.max(...COMMANDS.map(name => name.length), ...OPTIONS.map(([flag]) => flag.length)) + 4;
  return [
    'ax — AX Engineering Harness',
    '',
    'A reusable engineering layer for reliable AI-assisted software development.',
    '',
    'Usage: ax <command> [options] [path]',
    '',
    'Commands:',
    ...COMMANDS.map(name => `  ${name.padEnd(width)}${COMMAND_HELP[name]?.summary ?? ''}`),
    '',
    'Options:',
    ...OPTIONS.map(([flag, description]) => `  ${flag.padEnd(width)}${description}`),
    '',
    'Run `ax <command> --help` for a command\'s options.',
    'Nothing in this repository is executed unless you ask for it with `ax quality --execute`.',
  ];
}

export function writeHelp(io: Io, command?: string): void {
  const lines = command ? COMMAND_HELP[command]?.detail : undefined;
  for (const line of lines ?? generalHelp()) io.out(line);
}

export function writeVersion(io: Io): void {
  io.out(CLI_VERSION);
}
