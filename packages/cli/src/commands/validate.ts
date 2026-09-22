import { checkContextFiles } from '@ax-harness/core';
import { EXIT, type ExitCode, type Io } from '../io.js';
import { loadResolved, reportIssues } from '../project.js';
import type { ParsedArgs } from '../args.js';

function describeRunner(availability: string): string {
  return availability === 'wrapper-present'
    ? 'wrapper present, not executed'
    : 'no wrapper; falls back to PATH, which was not verified';
}

export async function validate(io: Io, args: ParsedArgs): Promise<ExitCode> {
  const outcome = await loadResolved(args.positionals[0]);
  if (!outcome.ok) return reportIssues(io, outcome.issues);

  const { root } = outcome;
  const { profile, buildSystem, runner, commands, config, areas, evidence } = outcome.resolved;
  const context = await checkContextFiles(config, root);
  if (context.length) return reportIssues(io, context);

  io.out('Valid project configuration and context references.');
  io.out(`Profile: ${profile.id} (${profile.status})`);

  if (buildSystem && runner) {
    const selected = config.project.build_system ? 'explicitly selected' : 'detected';
    io.out(`Build system: ${buildSystem} (${selected})`);
    io.out(`Runner: ${runner.command} (${describeRunner(runner.availability)})`);
  }

  for (const area of areas) {
    io.out(`Area ${area.id}: ${area.path} resolved by ${area.profile.id} (${area.buildSystem})`);
    io.out(`  runner: ${area.runner.command} (${describeRunner(area.runner.availability)})`);
    io.out(`  roles: ${area.roles.join(', ')}`);
  }

  if (evidence.found.length > 0 || evidence.missing.length > 0) {
    io.out(`Supporting evidence present: ${evidence.found.join(', ') || 'none'}`);
    if (evidence.missing.length > 0) {
      io.out(`  absent (which disproves nothing): ${evidence.missing.join(', ')}`);
    }
  }

  for (const [slot, command] of Object.entries(commands)) {
    io.out(`  ${slot} [${command.source}] ${command.command}`);
  }
  io.out(`Assumptions and limitations: harness/profiles/${profile.id}/profile.json`);
  io.out('Validation and resolution do not execute gates. No commands were run.');
  return EXIT.ok;
}
