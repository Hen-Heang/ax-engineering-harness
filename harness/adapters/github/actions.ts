import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { runProgram, type ProgramRunner } from '../../core/execution/program.js';
import { checkBranchName, checkSlug } from '../../core/delivery/validate.js';
import type { DeploymentAdapter } from '../../core/delivery/deploy.js';

/**
 * Deployment by dispatching a checked-in GitHub Actions workflow.
 *
 * This is the only provider with an adapter in this version, chosen because what it
 * runs is reviewable in the repository and its credentials stay with GitHub: the
 * adapter holds none, and `gh` authenticates the dispatch. The workflow receives the
 * branch as its ref; core has already checked, immediately before this runs, that
 * the remote branch is at the planned commit.
 *
 * A dispatch is reported as `dispatched`, never as a deployment that succeeded. What
 * the workflow then does is a CI result, and `ax ci` is how to read it.
 */

const WORKFLOW = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\.ya?ml$/;

export interface GitHubActionsOptions {
  cwd: string;
  runner?: ProgramRunner;
}

export function githubActionsDeployment(options: GitHubActionsOptions): DeploymentAdapter {
  const runner = options.runner ?? runProgram;
  return {
    provider: 'github-actions',

    async detect(root, target) {
      if (target.workflow === undefined || !WORKFLOW.test(target.workflow)) return { found: false, evidence: [] };
      const path = `.github/workflows/${target.workflow}`;
      try {
        return (await stat(join(root, '.github', 'workflows', target.workflow))).isFile()
          ? { found: true, evidence: [path] }
          : { found: false, evidence: [] };
      } catch {
        return { found: false, evidence: [] };
      }
    },

    async plan(context) {
      const blockers = [];
      if (context.slug === null) {
        blockers.push({ code: 'not-github', message: 'The remote is not a github.com repository.' });
      }
      if (context.target.workflow === undefined || !WORKFLOW.test(context.target.workflow)) {
        blockers.push({ code: 'workflow-invalid', message: 'The target does not name a valid workflow file.' });
      }
      return {
        steps: [`gh workflow run ${context.target.workflow ?? '?'} --ref ${context.branch}`],
        blockers,
        requiresPushedBranch: true,
      };
    },

    async execute(context) {
      const workflow = context.target.workflow;
      if (context.slug === null || !checkSlug(context.slug).ok || workflow === undefined || !WORKFLOW.test(workflow)
        || !checkBranchName(context.branch).ok) {
        return { outcome: 'failed', code: 'invalid-request', reference: null };
      }
      const result = await runner('gh', ['workflow', 'run', workflow, '--repo', context.slug, '--ref', context.branch], {
        cwd: options.cwd,
        timeoutSeconds: 60,
        env: { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' },
      });
      if (result.status === 'succeeded') return { outcome: 'dispatched', code: null, reference: workflow };
      const code = result.status === 'unavailable' ? 'tool-missing' : result.status === 'timed-out' ? 'timed-out' : 'dispatch-failed';
      return { outcome: 'failed', code, reference: workflow };
    },
  };
}
