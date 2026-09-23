import { executeGitDelivery, planGitDelivery, type GitDeliveryPlan, type GitDeliveryRequest } from '@ax-harness/core';
import { decisionText, recordDelivery, row, section, services, short } from '../delivery.js';
import { EXIT, type ExitCode, type Io } from '../io.js';
import { invocation } from '../invocation.js';
import { loadResolved, reportIssues } from '../project.js';
import { CLI_ACTOR } from './quality.js';
import type { ParsedArgs } from '../args.js';

/**
 * `ax git`: branch, commit exactly the named files, and push that branch.
 *
 * Preview is the default and changes nothing. `--execute` needs the plan identifier
 * the preview printed, and runs only if a plan rebuilt from the repository as it is
 * now has that same identifier, so what runs is what was reviewed.
 */

function usage(io: Io, message: string): ExitCode {
  io.err(message);
  io.err('Run `ax git --help` for usage.');
  return EXIT.usage;
}

function render(io: Io, plan: GitDeliveryPlan, push: boolean): void {
  const repo = plan.repository;
  io.out('AX Git Plan');
  section(io, 'Repository');
  row(io, 'name', repo.name || 'unknown');
  row(io, 'current branch', repo.branch ?? (repo.head ? 'detached HEAD' : 'unknown'));
  row(io, 'HEAD', short(repo.head));
  const def = repo.defaultBranch;
  row(io, 'default branch', def?.status === 'known'
    ? `${def.name} (${def.evidence.map(item => item.source).join(', ')})`
    : def?.status ?? 'unknown');
  const remote = repo.remote;
  row(io, 'remote', !push ? 'not used (--no-push)'
    : remote?.exists ? `${remote.name}${remote.slug ? ` (github.com/${remote.slug})` : remote.host ? ` (${remote.host})` : ''}`
      : `${remote?.name ?? 'origin'} (missing)`);
  if (repo.counts) {
    const c = repo.counts;
    row(io, 'changes', `modified ${c.modified + c['type-changed']}, new ${c.added + c.untracked}, deleted ${c.deleted}, conflicted ${c.conflicted}`);
  }

  section(io, 'Selected files');
  if (plan.files.length === 0) io.out('  none accepted');
  for (const file of plan.files) io.out(`  ${file.kind.padEnd(12)}${file.path}`);
  if (plan.unrelated.length > 0) {
    section(io, 'Not selected (left exactly as they are)');
    for (const path of plan.unrelated.slice(0, 20)) io.out(`  ${path}`);
    if (plan.unrelated.length > 20) io.out(`  … and ${plan.unrelated.length - 20} more`);
  }

  section(io, 'Proposal');
  row(io, 'branch', `${plan.branch}${plan.createBranch ? ' (new)' : ' (current)'}`);
  const [subject, ...rest] = plan.message.split('\n');
  row(io, 'commit', subject ?? '');
  if (rest.some(line => line.trim())) row(io, '', `(+ ${rest.filter(line => line.trim()).length} body line(s))`);

  section(io, 'Actions');
  for (const decision of plan.decisions) {
    io.out(`  ${decision.action.padEnd(22)}${decision.capability.padEnd(22)}${decisionText(decision.decision)}`);
  }
  section(io, 'Forbidden');
  for (const decision of plan.forbidden) {
    io.out(`  ${decision.capability.padEnd(44)}${decisionText(decision.decision)}`);
  }

  if (plan.blockers.length > 0) {
    section(io, 'Blocked');
    for (const blocker of plan.blockers) io.out(`  [${blocker.code}] ${blocker.message}`);
  }
}

export async function git(io: Io, args: ParsedArgs): Promise<ExitCode> {
  const branch = args.value('--branch');
  const message = args.value('--message');
  if (branch === undefined) return usage(io, 'ax git needs --branch <name>.');
  const files = args.list('--file');
  // No files means a retry of a failed push, which commits nothing and needs no message.
  if (message === undefined && (files.length > 0 || args.has('--no-push'))) {
    return usage(io, 'ax git needs --message <text>.');
  }
  const execute = args.has('--execute');
  const expected = args.value('--plan');
  if (execute && expected === undefined) {
    return usage(io, '--execute needs --plan <id>, the identifier the preview printed.');
  }
  if (!execute && expected !== undefined) return usage(io, '--plan is only meaningful with --execute.');

  const loaded = await loadResolved(args.positionals[0]);
  if (!loaded.ok) return reportIssues(io, loaded.issues);
  const { config } = loaded.resolved;
  const { git: client } = services(loaded.root);

  const request: GitDeliveryRequest = {
    root: loaded.root,
    project: config,
    actor: CLI_ACTOR,
    branch,
    message: message ?? '',
    files,
    push: !args.has('--no-push'),
    ...(args.value('--remote') === undefined ? {} : { remote: args.value('--remote') as string }),
    ...(args.value('--default-branch') === undefined ? {} : { defaultBranch: args.value('--default-branch') as string }),
  };

  if (!execute) {
    const plan = await planGitDelivery(client, request);
    render(io, plan, request.push);
    io.out('');
    if (!plan.ready) {
      io.out('Nothing executed. The plan is blocked; resolve the items above and preview again.');
      return EXIT.failure;
    }
    io.out(`Plan: ${plan.digest}`);
    io.out('Nothing executed.');
    io.out(`To carry out exactly this plan, re-run the same ${invocation()} git command with --execute --plan ${plan.digest}`);
    return EXIT.ok;
  }

  const result = await executeGitDelivery(client, request, expected as string);
  io.out('AX Git Execution');
  section(io, 'Result');
  row(io, 'plan', expected as string);
  row(io, 'outcome', result.outcome.toUpperCase());
  if (result.code) row(io, 'reason', result.code);
  if (result.message) io.out(`  ${result.message}`);
  for (const step of result.steps) io.out(`  ${step.action.padEnd(22)}${step.status.toUpperCase()}${step.code ? `  (${step.code})` : ''}`);
  if (result.outcome === 'refused' && result.plan.blockers.length > 0) {
    for (const blocker of result.plan.blockers) io.out(`  [${blocker.code}] ${blocker.message}`);
  }
  row(io, 'branch', result.plan.branch);
  row(io, 'commit', result.commit ?? 'none created');
  row(io, 'pushed', result.pushed ? `yes, to ${result.plan.repository.remote?.name ?? 'origin'}` : 'no');
  io.out('');

  await recordDelivery(io, loaded.root, {
    operation: 'git',
    project: config.project.name,
    startedAt: result.startedAt,
    finishedAt: result.finishedAt,
    outcome: result.outcome,
    ...(/^[0-9a-f]{16}$/.test(expected as string) ? { plan: expected as string } : {}),
    repository: {
      ...(result.plan.repository.remote?.exists ? { remote: result.plan.repository.remote.name } : {}),
      ...(result.plan.repository.remote?.slug ? { slug: result.plan.repository.remote.slug } : {}),
      ...(/^[A-Za-z0-9._/-]{1,128}$/.test(result.plan.branch) ? { branch: result.plan.branch } : {}),
      ...(result.plan.repository.head ? { headBefore: result.plan.repository.head } : {}),
      ...(result.commit ? { commit: result.commit } : {}),
    },
    files: result.plan.files.map(file => file.path),
    steps: result.steps.map(step => ({ action: step.action, status: step.status, ...(step.code ? { code: step.code } : {}) })),
    notes: [result.code ? `Stopped: ${result.code}.` : result.pushed ? 'Committed and pushed as planned.' : 'Committed as planned; not pushed.'],
  });
  return result.outcome === 'succeeded' ? EXIT.ok : EXIT.failure;
}
