import { dirname, resolve } from 'node:path';
import {
  inspectClaudeMcp, inspectDelivery, inspectProject, legacyCommands, loadProject, planClaudeMigration,
  type DeliveryReadiness, type DoctorReport, type McpInspection, type MigrationPlan,
} from '@ax-harness/core';
import { EXIT, type ExitCode, type Io } from '../io.js';
import { services } from '../delivery.js';
import { invocation } from '../invocation.js';
import { DEFAULT_DECLARATION } from '../project.js';
import { wrap } from '../text.js';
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
  // "none declared" answers the whole section, so it may only be printed when the
  // section is genuinely empty — an UNDECLARED row underneath it would contradict it.
  if (report.context.length === 0 && report.contextGaps.length === 0) io.out('  none declared');
  for (const entry of report.context) {
    row(entry.key, `${entry.status === 'present' ? 'PRESENT' : 'MISSING'}  ${entry.path}`);
  }
  /*
   * An area that exists with no document written for it. Printed as an observation
   * with its evidence rather than as a fault, because every context reference is
   * optional and nothing in the harness reads or enforces one. The evidence is what
   * makes the observation checkable, so it is wrapped rather than run off the edge.
   */
  for (const gap of report.contextGaps) {
    const [first, ...rest] = wrap(`UNDECLARED  found ${gap.evidence.join(', ')}`, 54);
    row(gap.key, first ?? 'UNDECLARED');
    for (const line of rest) io.out(`  ${''.padEnd(22)}${line}`);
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
  io.out('and a manifest was read but never interpreted. Undeclared areas above rest on');
  io.out('known file and manifest names at this root; no source was scanned or read.');
}

/**
 * The Claude workspace, reported beside the project but never mixed into it.
 *
 * This is rendered here rather than returned by `inspectProject` for the same reason
 * the packs reach adoption as an argument: the diagnostic owns the vendor-neutral
 * declaration, and which assistant a project keeps a workspace for is the CLI's
 * composition. An old command name is a client-adapter matter, so it is reported and
 * never counted as a configuration failure.
 */
function renderWorkspace(io: Io, plan: MigrationPlan): void {
  const legacy = legacyCommands(plan);
  if (!plan.adopted || legacy.length === 0) return;

  const width = Math.max(...legacy.map(rename => rename.from.length)) + 5;
  io.out('');
  io.out('Claude workspace');
  // A count of what is on disk, not a claim that AX skills are "available": this
  // looked in one directory and that is all it may report.
  io.out(`  ${'ax- commands'.padEnd(22)}${plan.present.length} present`);
  io.out('');
  io.out('  Legacy commands detected:');
  for (const rename of legacy) io.out(`    /${`${rename.from}`.padEnd(width)}→  /${rename.to}`);
  io.out('');
  io.out(`  Recommended: \`${invocation()} migrate\` previews the rename. It writes nothing,`);
  io.out('  and a skill you have edited is preserved rather than moved.');
  io.out('  This is a client-adapter matter, not a fault in the declaration above.');
}

/**
 * What this client is configured to connect to, beside what the project declared.
 *
 * A database MCP server configured in a repository whose declaration switches
 * database access off is a disagreement between two files, and the command exits
 * non-zero on it. That is reporting with consequences rather than enforcement: AX is
 * not in the client's call path, so it can fail a check and cannot stop a call.
 * Server names only are printed — a server entry carries connection strings and keys,
 * and none of them is read.
 */
function renderMcp(io: Io, inspection: McpInspection): void {
  if (inspection.sources.length === 0 && inspection.findings.length === 0) return;
  const row = (label: string, value: string) => io.out(`  ${label.padEnd(22)}${value}`);

  io.out('');
  io.out('Database MCP');
  if (inspection.servers.length === 0) {
    io.out('  no MCP server configured in this repository');
  }
  for (const status of inspection.servers) {
    row(status.server, `${status.state.toUpperCase()}${status.declared ? '  bound' : '  not bound'}`);
  }
  for (const finding of inspection.findings) {
    io.out(`    [${finding.severity === 'error' ? 'MISMATCH' : 'note'}] ${finding.server}: ${finding.message}`);
  }
  if (inspection.mismatch) {
    io.out('');
    io.out('  The declaration and the client configuration disagree, so this check fails.');
    io.out('  Runtime enforcement of a database tool call is Planned; switching the server');
    io.out('  off, or enabling the tool deliberately, is what actually resolves it.');
  }
}

/**
 * Delivery readiness, reported and never acted on.
 *
 * Informational: nothing here changes the exit code, because a project that has not
 * set up delivery is not misconfigured. GitHub authentication is reported as
 * available or unavailable and nothing more.
 */
function renderDelivery(io: Io, report: DeliveryReadiness): void {
  const row = (label: string, value: string) => io.out(`  ${label.padEnd(22)}${value}`);
  io.out('');
  io.out('Git');
  row('repository', report.git.repository === 'present'
    ? report.git.matchesProjectRoot ? 'PRESENT' : 'PRESENT (project is not the top level)'
    : report.git.repository === 'git-unavailable' ? 'GIT NOT INSTALLED' : 'ABSENT');
  if (report.git.repository === 'present') {
    row('current branch', report.git.branch ?? 'detached HEAD');
    row('remote', report.git.remote ?? 'none');
    const branch = report.git.defaultBranch;
    row('default branch', branch?.status === 'known'
      ? `${branch.name} (${branch.evidence.map(item => item.source).join(', ')})`
      : branch?.status === 'conflict' ? 'CONFLICT between sources' : 'unknown');
  }

  io.out('');
  io.out('GitHub');
  row('tool', report.github.enabled ? 'enabled' : 'disabled');
  row('authentication', report.github.authentication === 'available' ? 'available'
    : report.github.authentication === 'not-checked' ? 'not checked' : 'unavailable');
  row('repository', report.git.slug ?? 'not a github.com remote');

  io.out('');
  io.out('Deployment');
  row('evidence', report.deployment.evidence.length > 0 ? report.deployment.evidence.join(', ') : 'none found');
  if (report.deployment.targets.length === 0) row('targets', 'none declared');
  for (const target of report.deployment.targets) {
    row(target.id, `${target.environment} via ${target.provider}${target.adapter ? '' : ' (no adapter)'}`);
  }

  io.out('');
  io.out('Delivery readiness');
  for (const entry of report.rows) row(entry.workflow, `${entry.state}  ${entry.detail}`);
  io.out('');
  io.out('  Evidence is presence, not correctness. Nothing was committed, pushed, or deployed.');
}

export async function doctor(io: Io, args: ParsedArgs): Promise<ExitCode> {
  const file = resolve(args.positionals[0] ?? DEFAULT_DECLARATION);
  const root = resolve(dirname(file), '..');
  const report = await inspectProject({ file, root, actor: CLI_ACTOR });
  render(io, report);

  /*
   * Loaded again rather than carried out of the report: the declaration belongs to
   * the vendor-neutral diagnostic, and comparing it against one client's
   * configuration is this CLI composing an adapter with it — the same way the
   * workspace below is composed rather than returned.
   */
  const loaded = await loadProject(file);
  const mcp = loaded.valid ? await inspectClaudeMcp(root, loaded.config) : null;
  if (mcp) renderMcp(io, mcp);
  renderWorkspace(io, await planClaudeMigration(root));
  if (loaded.valid) {
    const { git, host, adapters } = services(root);
    renderDelivery(io, await inspectDelivery({ root, project: loaded.config, actor: CLI_ACTOR, git, host, adapters }));
  }
  return report.configuration.status === 'fail' || mcp?.mismatch ? EXIT.failure : EXIT.ok;
}
