import { policy, type Capability } from './policy.js';

/**
 * Which capabilities something actually checks, stated once.
 *
 * Declaring a capability and enforcing one are different claims, and both the CLI's
 * `ax policy` and the console render this table rather than keeping their own copy,
 * so neither can drift into describing a boundary that does not exist.
 *
 * "Enforced" means a harness execution path consults `authorize` for the capability
 * before doing anything, and refuses when the answer is not `allowed`. It says
 * nothing about a tool that bypasses the harness: `git push` typed into a shell is
 * not affected by any row here.
 */

export type DeliveryArea = 'git' | 'pull-request' | 'ci' | 'deployment';

export interface CapabilityEnforcement {
  capability: Capability;
  /** The delivery workflow this capability belongs to, when it belongs to one. */
  area: DeliveryArea | null;
  /** The command paths that check this capability. Empty when nothing does. */
  enforcedBy: string[];
  /** Whether the harness can carry it out, and on what terms. */
  executable: 'yes' | 'requires-approval' | 'denied' | 'no';
  note: string;
}

const ENFORCED_BY: Readonly<Record<string, { by: string[]; note: string; area?: DeliveryArea }>> = {
  run_tests: { by: ['ax quality --execute'], note: 'Declared gate commands only.' },
  create_branch: { by: ['ax git --execute'], note: 'New prefixed working branch; never the default or a reserved name.', area: 'git' },
  commit_worktree: { by: ['ax git --execute'], note: 'Named files only; secret paths and private-key content refused.', area: 'git' },
  push_working_branch: { by: ['ax git --execute'], note: 'One explicit non-forced refspec to a non-mirror remote.', area: 'git' },
  github_read: { by: ['ax pr', 'ax doctor'], note: 'Repository metadata and open pull requests through gh.', area: 'pull-request' },
  read_ci: { by: ['ax ci', 'ax deploy'], note: 'Check runs and statuses for one exact commit.', area: 'ci' },
  create_pull_request: { by: ['ax pr --execute'], note: 'Approval bound to repository, head, base, commit, title, and body.', area: 'pull-request' },
  preview_deploy: { by: ['ax deploy --execute'], note: 'Declared preview/development targets with an adapter.', area: 'deployment' },
  staging_deploy: { by: ['ax deploy --execute'], note: 'Approval bound to target and commit; CI must have passed.', area: 'deployment' },
  production_deploy: { by: ['ax deploy'], note: 'Every production target is refused before any adapter is consulted.', area: 'deployment' },
  direct_main_push: { by: ['ax git'], note: 'A default or reserved branch is refused at plan time.', area: 'git' },
  force_push: { by: ['ax git'], note: 'No forced or lease-forced push can be constructed.', area: 'git' },
};

const DECLARED_ONLY: Readonly<Record<string, string>> = {
  read_code: 'Reading is not gated by the harness.',
  read_docs: 'Reading is not gated by the harness.',
  edit_worktree: 'Editing happens in the assistant or the editor, outside the harness.',
  comment_issue_or_pr: 'No comment operation exists yet.',
  database_metadata: 'Decided by the database evaluator; no connector executes it.',
  database_write: 'Denied by the evaluator; no connector exists.',
  secrets_access: 'Denied; no harness path reads a secret.',
};

function executable(capability: Capability, enforced: boolean): CapabilityEnforcement['executable'] {
  if (capability.deniedToAllAgents) return 'denied';
  if (!enforced) return 'no';
  return capability.humanApproval ? 'requires-approval' : 'yes';
}

export function capabilityEnforcement(): CapabilityEnforcement[] {
  return policy.capabilities.map(capability => {
    const enforced = ENFORCED_BY[capability.id];
    return {
      capability,
      area: enforced?.area ?? null,
      enforcedBy: enforced?.by ?? [],
      executable: executable(capability, enforced !== undefined),
      note: enforced?.note ?? DECLARED_ONLY[capability.id] ?? 'Declared; nothing checks it yet.',
    };
  });
}

/** Capability identifiers some harness path checks. */
export const enforcedCapabilityIds: readonly string[] = Object.keys(ENFORCED_BY);
