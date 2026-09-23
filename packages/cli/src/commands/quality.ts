import {
  authorizeExecution, buildRunRecord, commitSnapshot, EXECUTION_CAPABILITY, executeQualityPlan, gitClient,
  initialStatuses, persistRunRecord, pipelinePassed, planQuality, summarize,
  type QualityActor, type QualityGateResult,
} from '@ax-harness/core';
import { EXIT, type ExitCode, type Io } from '../io.js';
import { loadResolved, reportIssues } from '../project.js';
import type { ParsedArgs } from '../args.js';

/*
 * The CLI runs as the person who typed the command, in their own checkout. That is
 * not an agent acting under a role, and labeling it one would put a capability
 * decision in the record that nothing actually made.
 */
export const CLI_ACTOR: QualityActor = { kind: 'human-cli' };

function duration(milliseconds: number | undefined): string {
  return milliseconds === undefined ? '' : `${(milliseconds / 1000).toFixed(1)}s`;
}

function gateDetail(gate: QualityGateResult): string {
  if (gate.execution?.status === 'unsupported') {
    return `Unsupported command (${gate.execution.unsupportedReason ?? 'unsupported syntax'})`;
  }
  if (gate.reason === 'manual') return 'Manual';
  if (gate.reason === 'no-command') return 'No command configured';
  if (gate.reason === 'prior-gate-failed') return 'Not run after an earlier gate failed';
  if (gate.reason === 'executable-not-found') return 'Command not found on this machine';
  if (gate.reason === 'shell-required') {
    return 'Needs a shell to start on this platform; the harness will not start one';
  }
  if (gate.reason === 'capability-denied') return 'The acting actor may not run commands';
  if (gate.reason === 'approval-required') return 'Awaiting human approval';
  if (gate.execution?.status === 'execution-error') {
    return `Could not execute (${gate.execution.errorCode ?? 'spawn-error'})`;
  }
  return '';
}

export async function quality(io: Io, args: ParsedArgs): Promise<ExitCode> {
  const outcome = await loadResolved(args.positionals[0]);
  if (!outcome.ok) return reportIssues(io, outcome.issues);

  const plan = planQuality(outcome.resolved);
  if (!args.has('--execute')) {
    const statuses = initialStatuses(plan);
    const counts = summarize(statuses);
    const scope = outcome.resolved.buildSystem ?? `${outcome.resolved.areas.length} composed areas`;

    io.out(`Quality pipeline for profile ${outcome.resolved.profile.id} (${scope}).`);
    io.out('');
    io.out(`${'stage'.padEnd(19)}${'readiness'.padEnd(16)}${'source'.padEnd(9)}command`);
    for (const entry of plan) {
      const row = `${entry.stage.id.padEnd(19)}${entry.readiness.padEnd(16)}${(entry.commandSource ?? '').padEnd(9)}${entry.command ?? ''}`;
      io.out(row.trimEnd());
    }
    io.out('');
    io.out(`Outcomes: ${counts.passed} passed, ${counts.failed} failed, ${counts.unavailable} unavailable, ${counts.unrun} unrun.`);
    io.out(`Pipeline passed: ${pipelinePassed(statuses)}.`);
    io.out('No gate was executed. Readiness is not an outcome, and unrun is not a pass.');
    return EXIT.ok;
  }

  const { config, profile } = outcome.resolved;
  io.out('AX Quality Run');
  io.out('');
  io.out(`Project: ${config.project.name}`);
  io.out(`Profile: ${profile.id}`);
  io.out(`Root: ${outcome.root}`);

  /*
   * Say up front whether this is allowed at all. The executor decides for itself
   * regardless — this only avoids announcing a list of commands the actor may
   * not run.
   */
  const decision = authorizeExecution(CLI_ACTOR, config);
  const actorLabel = CLI_ACTOR.kind === 'agent' ? `agent ${CLI_ACTOR.role}` : 'human at the CLI';
  io.out(`Actor: ${actorLabel}`);
  io.out(`Authorization: ${EXECUTION_CAPABILITY} ${decision.outcome}${
    decision.outcome === 'denied' ? ` (${decision.reason})` : ''}`);

  if (decision.outcome === 'allowed') {
    io.out('Commands to execute:');
    for (const entry of plan.filter(item => item.readiness === 'ready')) {
      io.out(`  ${entry.stage.title}: ${entry.command}`);
    }
    io.out(`Limits: ${config.limits.max_duration_seconds}s per command`);
  } else {
    io.out('No command will be run.');
  }
  io.out('');

  /*
   * Read before the gates run, so the record names the commit that was verified. A
   * gate that edits the tree makes the run describe no commit, which is checked
   * again afterwards rather than assumed.
   */
  const git = gitClient(outcome.root);
  const before = await commitSnapshot(git);

  const result = await executeQualityPlan(plan, {
    root: outcome.root,
    timeoutSeconds: config.limits.max_duration_seconds,
    execute: true,
    actor: CLI_ACTOR,
    project: config,
  });
  for (const gate of result.gates) {
    io.out(gate.title.toUpperCase());
    if (gate.command) io.out(`Command: ${gate.command}`);
    io.out(`Status: ${gate.outcome.toUpperCase()}`);
    if (gate.execution) io.out(`Duration: ${duration(gate.execution.durationMs)}`);
    const detail = gateDetail(gate);
    if (detail) io.out(detail);
    io.out('');
  }
  io.out('FINAL RESULT');
  io.out(result.finalStatus.toUpperCase());

  const after = before === null ? null : await commitSnapshot(git);
  const repository = before === null ? undefined : {
    ...before,
    clean: before.clean && after !== null && after.clean && after.commit === before.commit,
  };
  if (repository) {
    io.out(`Commit: ${repository.commit.slice(0, 12)}${repository.clean ? '' : ' (working tree differed from it; this run verifies no commit)'}`);
  }

  const record = buildRunRecord({
    project: config.project.name,
    profile: profile.id,
    actor: CLI_ACTOR,
    execution: result,
    ...(repository === undefined ? {} : { repository }),
  });
  if (!record.valid) return reportIssues(io, record.issues);

  let code: ExitCode = EXIT.ok;
  const persisted = await persistRunRecord(outcome.root, record.record);
  if (!persisted.saved) {
    io.err(`Run record was not saved: ${persisted.code}.`);
    code = EXIT.failure;
  } else {
    io.out(`Recorded: ${persisted.file}`);
  }
  return result.finalStatus === 'pass' ? code : EXIT.failure;
}
