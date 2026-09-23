import {
  checkApprover, executePullRequest, planPullRequest, PULL_REQUEST_CAPABILITY,
  type PullRequestPlan, type PullRequestRequest,
} from '@ax-harness/core';
import { decisionText, recordDelivery, row, section, services, short } from '../delivery.js';
import { EXIT, type ExitCode, type Io } from '../io.js';
import { invocation } from '../invocation.js';
import { loadResolved, reportIssues } from '../project.js';
import { CLI_ACTOR } from './quality.js';
import type { ParsedArgs } from '../args.js';

/**
 * `ax pr`: propose a pushed working branch for review.
 *
 * Preview is the default. Creating the pull request needs the preview's plan
 * identifier and the name of the person approving it; together they form an
 * approval that covers this repository, head, base, commit, title and body, and
 * nothing else. There is no merge, and no flag that would request one.
 */

function usage(io: Io, message: string): ExitCode {
  io.err(message);
  io.err('Run `ax pr --help` for usage.');
  return EXIT.usage;
}

function render(io: Io, plan: PullRequestPlan): void {
  io.out('AX Pull Request Plan');
  section(io, 'Proposal');
  row(io, 'repository', plan.slug ?? 'unknown');
  row(io, 'head branch', plan.head ?? 'unknown');
  row(io, 'base branch', plan.base ?? 'unknown');
  row(io, 'commit', short(plan.commit));
  row(io, 'pushed', plan.pushed ? 'yes, remote branch is at this commit' : 'no');
  row(io, 'title', plan.title);
  const lines = plan.body.split('\n').filter(line => line.trim()).length;
  row(io, 'body', lines === 0 ? 'empty' : `${lines} line(s)`);

  section(io, 'Verification');
  const quality = plan.quality;
  if (quality === null) row(io, 'quality', 'not checked');
  else if (quality.status === 'not-recorded') row(io, 'quality', 'no run recorded for this commit');
  else {
    row(io, 'quality', `${quality.status} (${quality.runId ?? ''})`);
    for (const gate of quality.gates) row(io, `  ${gate.stage}`, gate.outcome);
  }
  row(io, 'review', 'not recorded by AX');

  section(io, 'Policy');
  row(io, PULL_REQUEST_CAPABILITY, decisionText(plan.authorization));

  if (plan.warnings.length > 0) {
    section(io, 'Warnings');
    for (const warning of plan.warnings) io.out(`  ${warning}`);
  }
  if (plan.blockers.length > 0) {
    section(io, 'Blocked');
    for (const blocker of plan.blockers) io.out(`  [${blocker.code}] ${blocker.message}`);
  }
}

export async function pr(io: Io, args: ParsedArgs): Promise<ExitCode> {
  const title = args.value('--title');
  if (title === undefined) return usage(io, 'ax pr needs --title <text>.');
  const execute = args.has('--execute');
  const expected = args.value('--plan');
  const approver = args.value('--approved-by');
  if (execute && (expected === undefined || approver === undefined)) {
    return usage(io, '--execute needs --plan <id> from the preview and --approved-by <person>.');
  }
  if (!execute && (expected !== undefined || approver !== undefined)) {
    return usage(io, '--plan and --approved-by are only meaningful with --execute.');
  }
  if (approver !== undefined && !checkApprover(approver).ok) return usage(io, '--approved-by must name a person on one line.');

  const loaded = await loadResolved(args.positionals[0]);
  if (!loaded.ok) return reportIssues(io, loaded.issues);
  const { config } = loaded.resolved;
  const { git, host } = services(loaded.root);

  const request: PullRequestRequest = {
    root: loaded.root,
    project: config,
    actor: CLI_ACTOR,
    title,
    body: args.value('--body') ?? '',
    ...(args.value('--head') === undefined ? {} : { head: args.value('--head') as string }),
    ...(args.value('--base') === undefined ? {} : { base: args.value('--base') as string }),
    ...(args.value('--commit') === undefined ? {} : { commit: args.value('--commit') as string }),
    ...(args.value('--remote') === undefined ? {} : { remote: args.value('--remote') as string }),
  };

  if (!execute) {
    const plan = await planPullRequest(git, host, request);
    render(io, plan);
    io.out('');
    if (!plan.ready) {
      io.out('Nothing created. The plan is blocked; resolve the items above and preview again.');
      return EXIT.failure;
    }
    io.out(`Plan: ${plan.digest}`);
    io.out('Nothing created.');
    io.out('A person must approve this exact plan. To create it, re-run the same');
    io.out(`${invocation()} pr command with --execute --plan ${plan.digest} --approved-by "<your name>"`);
    return EXIT.ok;
  }

  const grantedAt = new Date().toISOString();
  const approval = {
    capability: PULL_REQUEST_CAPABILITY,
    grantedBy: (checkApprover(approver as string) as { ok: true; value: string }).value,
    grantedAt,
    binding: expected as string,
  };
  const result = await executePullRequest(git, host, { ...request, approval }, expected as string);

  io.out('AX Pull Request');
  section(io, 'Result');
  row(io, 'outcome', result.outcome.toUpperCase());
  if (result.code) row(io, 'reason', result.code);
  if (result.message) io.out(`  ${result.message}`);
  if (result.outcome === 'refused') {
    for (const blocker of result.plan.blockers) io.out(`  [${blocker.code}] ${blocker.message}`);
  }
  if (result.pullRequest) {
    row(io, 'number', `#${result.pullRequest.number}`);
    row(io, 'url', result.pullRequest.url);
  }
  row(io, 'head', result.plan.head ?? 'unknown');
  row(io, 'base', result.plan.base ?? 'unknown');
  row(io, 'commit', short(result.plan.commit));
  row(io, 'approved by', approval.grantedBy);
  io.out('  Not merged. AX has no merge operation.');
  io.out('');

  await recordDelivery(io, loaded.root, {
    operation: 'pull-request',
    project: config.project.name,
    startedAt: result.startedAt,
    finishedAt: result.finishedAt,
    outcome: result.outcome,
    ...(/^[0-9a-f]{16}$/.test(expected as string) ? { plan: expected as string } : {}),
    approval: { capability: PULL_REQUEST_CAPABILITY, grantedBy: approval.grantedBy, grantedAt },
    repository: {
      ...(result.plan.slug ? { slug: result.plan.slug } : {}),
      ...(result.plan.head && /^[A-Za-z0-9._/-]{1,128}$/.test(result.plan.head) ? { branch: result.plan.head } : {}),
      ...(result.plan.base && /^[A-Za-z0-9._/-]{1,128}$/.test(result.plan.base) ? { base: result.plan.base } : {}),
      ...(result.plan.commit ? { commit: result.plan.commit } : {}),
    },
    steps: [{ action: 'CREATE_PULL_REQUEST', status: result.outcome === 'succeeded' ? 'done' : result.outcome === 'failed' ? 'failed' : 'skipped', ...(result.code ? { code: result.code } : {}) }],
    ...(result.pullRequest ? { pullRequest: { number: result.pullRequest.number, url: result.pullRequest.url } } : {}),
    notes: [result.outcome === 'succeeded' ? 'Pull request created; not merged.' : `Not created: ${result.code ?? 'unknown'}.`],
  });
  return result.outcome === 'succeeded' ? EXIT.ok : EXIT.failure;
}
