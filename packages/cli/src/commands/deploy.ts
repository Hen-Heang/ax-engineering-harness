import {
  authorize, checkApprover, ENVIRONMENT_CAPABILITY, executeDeployment, planDeployment,
  type DeploymentPlan, type DeploymentRequest,
} from '@ax-harness/core';
import { decisionText, recordDelivery, row, section, services, short } from '../delivery.js';
import { EXIT, type ExitCode, type Io } from '../io.js';
import { invocation } from '../invocation.js';
import { loadResolved, reportIssues } from '../project.js';
import { CLI_ACTOR } from './quality.js';
import type { ParsedArgs } from '../args.js';

/**
 * `ax deploy`: plan, and on request start, a declared non-production deployment.
 *
 * Production is denied by policy, and there is no flag here that touches that
 * decision: the command has no option that reaches `authorize` other than the target
 * and an approval, and an approval never lifts a denial.
 */

function usage(io: Io, message: string): ExitCode {
  io.err(message);
  io.err('Run `ax deploy --help` for usage.');
  return EXIT.usage;
}

function render(io: Io, plan: DeploymentPlan): void {
  io.out('AX Deployment Plan');
  section(io, 'Target');
  row(io, 'target', plan.target?.id ?? 'unknown');
  row(io, 'environment', plan.target?.environment ?? 'unknown');
  row(io, 'provider', plan.target?.provider ?? 'unknown');
  if (plan.target?.workflow) row(io, 'workflow', `.github/workflows/${plan.target.workflow}`);

  if (plan.decision === 'denied') {
    section(io, 'Policy');
    row(io, plan.capability ?? 'capability', 'DENIED');
    io.out('');
    io.out('DENIED');
    io.out('');
    io.out(plan.denial ?? 'This deployment is denied.');
    return;
  }

  section(io, 'Source');
  row(io, 'branch', plan.branch ?? 'unknown');
  row(io, 'commit', short(plan.commit));
  row(io, 'repository', plan.slug ?? 'not a github.com repository');

  section(io, 'Verification');
  const quality = plan.quality;
  row(io, 'quality', quality === null ? 'not checked' : quality.status);
  for (const gate of quality?.gates ?? []) row(io, `  ${gate.stage}`, gate.outcome);
  row(io, 'CI', plan.ci === null ? 'not read' : `${plan.ci.overall}${plan.ci.reason ? ` (${plan.ci.reason})` : ''}`);

  if (plan.steps.length > 0) {
    section(io, 'Would run');
    for (const step of plan.steps) io.out(`  ${step}`);
  }
  section(io, 'Policy');
  row(io, plan.capability ?? 'capability', decisionText(plan.authorization));
  if (plan.warnings.length > 0) {
    section(io, 'Warnings');
    for (const warning of plan.warnings) io.out(`  ${warning}`);
  }
  if (plan.blockers.length > 0) {
    section(io, 'Blocked');
    for (const blocker of plan.blockers) io.out(`  [${blocker.code}] ${blocker.message}`);
  }
}

function listTargets(io: Io, request: Omit<DeploymentRequest, 'target'>): ExitCode {
  const targets = request.project.delivery?.deployment?.targets ?? [];
  io.out('AX Deployment Targets');
  io.out('');
  if (targets.length === 0) {
    io.out('  No targets declared. Declare them under delivery.deployment.targets in .ax/project.yaml.');
    return EXIT.ok;
  }
  for (const target of targets) {
    const capability = ENVIRONMENT_CAPABILITY[target.environment];
    const decision = authorize({ actor: request.actor, capability, project: request.project });
    io.out(`  ${target.id.padEnd(20)}${target.environment.padEnd(13)}${target.provider.padEnd(16)}${capability} ${decisionText(decision)}`);
  }
  io.out('');
  io.out('Nothing deployed. Choose one with --target <id> to see its plan.');
  return EXIT.ok;
}

export async function deploy(io: Io, args: ParsedArgs): Promise<ExitCode> {
  const execute = args.has('--execute');
  const target = args.value('--target');
  const expected = args.value('--plan');
  const approver = args.value('--approved-by');
  if (execute && (target === undefined || expected === undefined)) {
    return usage(io, '--execute needs --target <id> and --plan <id> from the preview.');
  }
  if (!execute && (expected !== undefined || approver !== undefined)) {
    return usage(io, '--plan and --approved-by are only meaningful with --execute.');
  }
  if (approver !== undefined && !checkApprover(approver).ok) return usage(io, '--approved-by must name a person on one line.');

  const loaded = await loadResolved(args.positionals[0]);
  if (!loaded.ok) return reportIssues(io, loaded.issues);
  const { config } = loaded.resolved;
  const { git, host, adapters } = services(loaded.root);
  const base = {
    root: loaded.root,
    project: config,
    actor: CLI_ACTOR,
    ...(args.value('--commit') === undefined ? {} : { commit: args.value('--commit') as string }),
  };
  if (target === undefined) return listTargets(io, base);

  const deps = { git, adapters, ...(config.tools.github.enabled ? { host } : {}) };

  if (!execute) {
    const plan = await planDeployment({ ...base, target }, deps);
    render(io, plan);
    io.out('');
    if (plan.decision === 'denied' || plan.decision === 'blocked') {
      io.out('Nothing deployed.');
      return EXIT.failure;
    }
    io.out(`Plan: ${plan.digest}`);
    io.out('Nothing deployed.');
    const approval = plan.decision === 'requires-approval' ? ' --approved-by "<your name>"' : '';
    io.out(`To start exactly this deployment, re-run the same ${invocation()} deploy command with --execute --plan ${plan.digest}${approval}`);
    return EXIT.ok;
  }

  const grantedAt = new Date().toISOString();
  const capability = config.delivery?.deployment?.targets.find(item => item.id === target);
  const approval = approver === undefined || capability === undefined ? undefined : {
    capability: ENVIRONMENT_CAPABILITY[capability.environment],
    grantedBy: (checkApprover(approver) as { ok: true; value: string }).value,
    grantedAt,
    binding: expected as string,
  };
  const result = await executeDeployment({ ...base, target, ...(approval ? { approval } : {}) }, deps, expected as string);

  io.out('AX Deployment');
  section(io, 'Result');
  row(io, 'target', target);
  row(io, 'outcome', result.outcome.toUpperCase());
  if (result.code) row(io, 'reason', result.code);
  if (result.message) io.out(`  ${result.message}`);
  if (result.outcome === 'refused') {
    for (const blocker of result.plan.blockers) io.out(`  [${blocker.code}] ${blocker.message}`);
  }
  row(io, 'commit', short(result.plan.commit));
  if (result.reference) row(io, 'reference', result.reference);
  if (result.outcome === 'dispatched') {
    io.out('  The provider accepted the request. That is not a finished deployment;');
    io.out(`  read the workflow's result with \`${invocation()} ci\`.`);
  }
  io.out('');

  const planTarget = result.plan.target;
  await recordDelivery(io, loaded.root, {
    operation: 'deploy',
    project: config.project.name,
    startedAt: result.startedAt,
    finishedAt: result.finishedAt,
    outcome: result.outcome,
    ...(/^[0-9a-f]{16}$/.test(expected as string) ? { plan: expected as string } : {}),
    ...(approval ? { approval: { capability: approval.capability, grantedBy: approval.grantedBy, grantedAt } } : {}),
    repository: {
      ...(result.plan.slug ? { slug: result.plan.slug } : {}),
      ...(result.plan.branch && /^[A-Za-z0-9._/-]{1,128}$/.test(result.plan.branch) ? { branch: result.plan.branch } : {}),
      ...(result.plan.commit ? { commit: result.plan.commit } : {}),
    },
    ...(planTarget ? { deployment: { target: planTarget.id, environment: planTarget.environment, provider: planTarget.provider } } : {}),
    steps: [{ action: 'DEPLOY', status: result.outcome === 'dispatched' || result.outcome === 'succeeded' ? 'done' : result.outcome === 'failed' ? 'failed' : 'skipped', ...(result.code ? { code: result.code } : {}) }],
    notes: [result.outcome === 'dispatched' ? 'Dispatched; the deployment outcome is not known to AX.' : `Outcome: ${result.outcome}.`],
  });
  return result.outcome === 'dispatched' || result.outcome === 'succeeded' ? EXIT.ok : EXIT.failure;
}
