import {
  checkBranchName, checkSha, readCiStatus, readRepositoryState, type CiStatus,
} from '@ax-harness/core';
import { decisionText, recordDelivery, row, section, services, short } from '../delivery.js';
import { EXIT, type ExitCode, type Io } from '../io.js';
import { loadResolved, reportIssues } from '../project.js';
import { CLI_ACTOR } from './quality.js';
import type { ParsedArgs } from '../args.js';

/**
 * `ax ci`: what CI says about one exact commit.
 *
 * Read-only. The exit code is 0 only when CI passed, so a script cannot mistake
 * pending, absent, or unreadable CI for a green build.
 */

function usage(io: Io, message: string): ExitCode {
  io.err(message);
  io.err('Run `ax ci --help` for usage.');
  return EXIT.usage;
}

function render(io: Io, slug: string, status: CiStatus): void {
  io.out('AX CI Status');
  section(io, 'Commit');
  row(io, 'repository', slug);
  row(io, 'commit', short(status.commit));
  row(io, 'read_ci', decisionText(status.authorization));
  section(io, 'Checks');
  if (status.checks.length === 0) io.out('  none reported');
  for (const check of status.checks) {
    const weight = check.informational ? '  (informational, not counted)' : '';
    io.out(`  ${check.state.toUpperCase().padEnd(12)}${check.name}  [${check.source}: ${check.reported}]${weight}`);
  }
  section(io, 'Overall');
  io.out(`  ${status.overall.toUpperCase()}${status.reason ? `  (${status.reason})` : ''}`);
  if (status.overall !== 'passed') io.out('  Only PASSED means CI passed. Pending, unavailable, and unknown are not passes.');
}

export async function ci(io: Io, args: ParsedArgs): Promise<ExitCode> {
  const commitArg = args.value('--commit');
  const branchArg = args.value('--branch');
  if (commitArg !== undefined && branchArg !== undefined) return usage(io, 'Give --commit or --branch, not both.');
  if (commitArg !== undefined && !checkSha(commitArg).ok) return usage(io, '--commit needs a full 40-character SHA.');
  if (branchArg !== undefined && !checkBranchName(branchArg).ok) return usage(io, '--branch is not a valid branch name.');

  const loaded = await loadResolved(args.positionals[0]);
  if (!loaded.ok) return reportIssues(io, loaded.issues);
  const { config } = loaded.resolved;
  const { git, host } = services(loaded.root);

  const remote = args.value('--remote') ?? config.delivery?.git?.remote ?? 'origin';
  const state = await readRepositoryState(git, { remote });
  if (state.kind !== 'repository') {
    io.err('This project is not a readable git repository.');
    return EXIT.failure;
  }
  const slug = state.remote?.slug;
  if (!slug) {
    io.err(`Remote "${remote}" is not a github.com repository, so CI cannot be read.`);
    return EXIT.failure;
  }

  let commit = commitArg ?? state.head;
  if (branchArg !== undefined) {
    const sha = await git.run({ op: 'branch-sha', branch: branchArg });
    commit = sha.status === 'succeeded' ? sha.stdout.trim() : null;
  }
  if (commit === null || !checkSha(commit).ok) {
    io.err('No commit to inspect: the branch does not exist or the repository has no commit.');
    return EXIT.failure;
  }

  const startedAt = new Date().toISOString();
  const status = await readCiStatus(host, { project: config, actor: CLI_ACTOR, slug, commit });
  render(io, slug, status);
  io.out('');
  await recordDelivery(io, loaded.root, {
    operation: 'ci',
    project: config.project.name,
    startedAt,
    finishedAt: new Date().toISOString(),
    outcome: 'inspected',
    repository: { slug, commit },
    steps: [{ action: 'READ_CI', status: status.reason === null || status.reason === 'no-checks' || status.reason === 'only-informational' ? 'done' : 'failed', ...(status.reason ? { code: status.reason } : {}) }],
    ci: { overall: status.overall, checks: status.checks.length },
    notes: [`CI overall: ${status.overall}.`],
  });
  return status.overall === 'passed' ? EXIT.ok : EXIT.failure;
}
