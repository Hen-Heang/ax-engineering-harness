import { dirname, resolve } from 'node:path';
import { inspectProject, type DoctorReport } from '@ax-harness/core';
import { EXIT, type ExitCode, type Io } from '../io.js';
import { DEFAULT_DECLARATION } from '../project.js';
import { CLI_ACTOR } from './quality.js';
import type { ParsedArgs } from '../args.js';

const LABELS: Record<string, string> = {
  available: 'AVAILABLE',
  'not-installed': 'NOT INSTALLED',
  unsupported: 'UNSUPPORTED',
  'not-configured': 'NOT CONFIGURED',
  disabled: 'DISABLED',
  manual: 'MANUAL',
};

function render(io: Io, report: DoctorReport): void {
  const section = (title: string) => {
    io.out('');
    io.out(title);
  };
  const row = (label: string, value: string) => io.out(`  ${label.padEnd(22)}${value}`);

  io.out('AX Project Doctor');
  section('Project');
  row('name', report.project ?? 'unknown');
  row('root', report.root);
  if (report.profile) row('profile', `${report.profile.id} (${report.profile.status})`);

  section('Configuration');
  row('project.yaml', report.configuration.status.toUpperCase());
  for (const issue of report.configuration.issues) {
    io.out(`    ${issue.path} [${issue.code}] ${issue.message}`);
  }
  if (report.configuration.status === 'fail') {
    io.out('');
    io.out('Recommendations');
    for (const item of report.recommendations) io.out(`  - ${item}`);
    return;
  }

  section('Context');
  if (report.context.length === 0) io.out('  none declared');
  for (const entry of report.context) {
    row(entry.key, `${entry.status === 'present' ? 'PRESENT' : 'MISSING'}  ${entry.path}`);
  }

  section('Build system');
  if (report.buildSystem) {
    const wrapper = report.buildSystem.wrapper ? 'wrapper present' : 'no wrapper; PATH not verified';
    row(report.buildSystem.id, `${report.buildSystem.selection.toUpperCase()}  ${report.buildSystem.runner ?? ''} (${wrapper})`);
  } else if (report.areas.length > 0) {
    for (const area of report.areas) row(area.id, `${area.buildSystem}  ${area.path}`);
  } else {
    io.out('  none detected');
  }

  section('Quality');
  for (const entry of report.quality) {
    const suffix = entry.command ? `  ${entry.command}${entry.source ? ` [${entry.source}]` : ''}` : '';
    row(entry.title, `${LABELS[entry.availability] ?? entry.availability}${suffix}`);
    // A gate switched off in a project that can run it is the thing most worth saying.
    if (entry.unclaimed) io.out(`  ${''.padEnd(22)}^ but ${entry.unclaimed}`);
  }

  section('Tools');
  for (const tool of report.tools) {
    row(tool.id, `${tool.enabled ? 'ENABLED' : 'DISABLED'}${tool.mode ? `  (${tool.mode})` : ''}`);
  }

  section('Evals');
  row('definitions', String(report.evals));

  if (report.execution) {
    section('Execution');
    row('runnable now', `${report.execution.runnable} of ${report.execution.expected} command gates`);
    row('authorization', report.execution.authorization);
  }

  section('Recommendations');
  if (report.recommendations.length === 0) io.out('  nothing outstanding');
  for (const item of report.recommendations) io.out(`  - ${item}`);
  io.out('');
  io.out('No project command was executed. Availability is a filesystem lookup, not a run,');
  io.out('and a manifest was read but never interpreted.');
}

export async function doctor(io: Io, args: ParsedArgs): Promise<ExitCode> {
  const file = resolve(args.positionals[0] ?? DEFAULT_DECLARATION);
  const report = await inspectProject({
    file,
    root: resolve(dirname(file), '..'),
    actor: CLI_ACTOR,
  });
  render(io, report);
  return report.configuration.status === 'fail' ? EXIT.failure : EXIT.ok;
}
