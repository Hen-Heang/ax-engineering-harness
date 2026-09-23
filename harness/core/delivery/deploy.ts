import { authorize, type Actor, type AuthorizationDecision, type HumanApproval } from '../permissions/authorize.js';
import { firstLine, type GitClient } from '../git/client.js';
import { isHarnessRecord, readRepositoryState } from '../git/state.js';
import { readCiStatus, type CiStatus } from './ci.js';
import { qualityEvidence, type QualityEvidence } from './evidence.js';
import { checkSha, checkTargetId, planDigest } from './validate.js';
import type { Blocker } from '../git/delivery.js';
import type { CodeHost } from './hosts.js';
import type { DeploymentTarget, ProjectConfig } from '../../config/project.generated.js';

/**
 * Deployment as its own domain: declared targets, exact commits, and a provider
 * adapter that does only what it is told.
 *
 * Production is denied, and not by a check in this file. `production_deploy` is
 * denied to every actor by the policy, the project schema pins it to false, and the
 * decision below comes from `authorize` like any other — so there is no flag,
 * approval, or target shape that reaches a production deployment, and a production
 * plan stops at the denial without consulting an adapter at all.
 *
 * A deployment is of a commit, never of a working tree. The tree must be clean, the
 * commit pushed, the provider told exactly which ref, and a quality run must be
 * recorded as passing over that clean commit. Starting a deployment is not the same
 * as it succeeding, and a result says which of the two happened.
 */

export type DeploymentEnvironment = DeploymentTarget['environment'];

export const DEPLOYMENT_ENVIRONMENTS: readonly DeploymentEnvironment[] = [
  'preview', 'development', 'staging', 'production',
];

/** The capability each environment spends. Development is a preview-class, non-shared target. */
export const ENVIRONMENT_CAPABILITY: Readonly<Record<DeploymentEnvironment, string>> = {
  preview: 'preview_deploy',
  development: 'preview_deploy',
  staging: 'staging_deploy',
  production: 'production_deploy',
};

export interface DeploymentContext {
  root: string;
  target: DeploymentTarget;
  slug: string | null;
  branch: string;
  commit: string;
}

export interface DeploymentDispatch {
  /** `dispatched` is a request the provider accepted, not a finished deployment. */
  outcome: 'dispatched' | 'succeeded' | 'failed';
  code: string | null;
  /** A provider reference a person can look up, such as a workflow name. Never a credential. */
  reference: string | null;
}

/** A provider, implemented by an adapter. Core decides; the adapter carries out. */
export interface DeploymentAdapter {
  readonly provider: string;
  /** Evidence in the repository that this target is set up. Presence, never correctness. */
  detect(root: string, target: DeploymentTarget): Promise<{ found: boolean; evidence: string[] }>;
  /** Provider-specific preconditions, and the steps execution would take. */
  plan(context: DeploymentContext): Promise<{ steps: string[]; blockers: Blocker[]; requiresPushedBranch: boolean }>;
  execute(context: DeploymentContext): Promise<DeploymentDispatch>;
}

export interface DeploymentRequest {
  root: string;
  project: ProjectConfig;
  actor: Actor;
  target: string;
  /** When given, HEAD must be exactly this commit. */
  commit?: string;
  approval?: HumanApproval;
}

export interface DeploymentDependencies {
  git: GitClient;
  adapters: readonly DeploymentAdapter[];
  /** For CI, when the provider has a code host. Absent means CI cannot be read. */
  host?: CodeHost;
}

export type DeploymentDecisionKind = 'allowed' | 'requires-approval' | 'denied' | 'blocked';

export interface DeploymentPlan {
  decision: DeploymentDecisionKind;
  /** Allowed and ready: the only state that may start a deployment. */
  executable: boolean;
  digest: string | null;
  target: DeploymentTarget | null;
  capability: string | null;
  authorization: AuthorizationDecision | null;
  branch: string | null;
  commit: string | null;
  slug: string | null;
  quality: QualityEvidence | null;
  ci: CiStatus | null;
  steps: string[];
  blockers: Blocker[];
  warnings: string[];
  /** Why a denied plan was denied, in words. */
  denial: string | null;
}

function remoteName(project: ProjectConfig): string {
  return project.delivery?.git?.remote ?? 'origin';
}

/** Plans one deployment. Starts nothing; contacts the code host only to read CI. */
export async function planDeployment(
  request: DeploymentRequest,
  deps: DeploymentDependencies,
): Promise<DeploymentPlan> {
  const blockers: Blocker[] = [];
  const warnings: string[] = [];
  const block = (code: string, message: string) => blockers.push({ code, message });
  const plan: DeploymentPlan = {
    decision: 'blocked', executable: false, digest: null, target: null, capability: null,
    authorization: null, branch: null, commit: null, slug: null, quality: null, ci: null,
    steps: [], blockers, warnings, denial: null,
  };
  const deny = (message: string): DeploymentPlan => ({ ...plan, decision: 'denied', denial: message });

  if (!checkTargetId(request.target).ok) return deny(`"${request.target}" is not a valid target identifier.`);
  const target = (request.project.delivery?.deployment?.targets ?? []).find(item => item.id === request.target);
  if (!target) return deny(`No deployment target "${request.target}" is declared in .ax/project.yaml.`);
  plan.target = target;

  if (!DEPLOYMENT_ENVIRONMENTS.includes(target.environment)) {
    return deny(`Target "${target.id}" names an unknown environment.`);
  }
  const capability = ENVIRONMENT_CAPABILITY[target.environment];
  plan.capability = capability;

  // The policy answers first. A production target stops here, before any adapter.
  const preliminary = authorize({ actor: request.actor, capability, project: request.project });
  if (preliminary.outcome === 'denied') {
    plan.authorization = preliminary;
    return deny(target.environment === 'production'
      ? 'Production deployment is denied by AX v0.x policy. No flag or approval changes that.'
      : `${capability} is denied (${preliminary.reason}).`);
  }

  const adapter = deps.adapters.find(item => item.provider === target.provider);
  if (!adapter) {
    return deny(`Provider "${target.provider}" has no AX adapter in this version, so nothing can be deployed through it.`);
  }

  const read = await readRepositoryState(deps.git, { remote: remoteName(request.project) });
  if (read.kind !== 'repository') {
    block(read.kind, 'The project is not a readable git repository.');
    return plan;
  }
  if (!read.matchesProjectRoot) block('not-repository-root', 'The project root is not the repository top level.');
  if (!read.statusRead) block('status-unreadable', 'git status could not be read.');
  if (read.inProgress.length > 0) block('operation-in-progress', `A ${read.inProgress.join(' and ')} is in progress.`);
  const edits = read.changes.filter(change => !isHarnessRecord(change.path));
  if (edits.length > 0) {
    block('dirty-tree', `The working tree has ${edits.length} uncommitted change(s). A deployment is of a commit, never of local edits.`);
  }
  if (read.head === null) {
    block('no-commits', 'The repository has no commit.');
    return plan;
  }
  if (read.branch === null) block('detached-head', 'HEAD is detached. Deploy from a branch.');
  plan.commit = read.head;
  plan.branch = read.branch;
  plan.slug = read.remote?.slug ?? null;
  if (request.commit !== undefined) {
    if (!checkSha(request.commit).ok) block('invalid-commit', 'The expected commit is not a full 40-character SHA.');
    else if (request.commit !== read.head) block('commit-mismatch', `HEAD is ${read.head.slice(0, 12)}, not the expected commit.`);
  }

  plan.quality = await qualityEvidence(request.root, read.head);
  if (plan.quality.status !== 'passed') {
    block('quality-not-passed', `No passing quality run over a clean tree is recorded for ${read.head.slice(0, 12)} (${plan.quality.status}). Run ax quality --execute on this commit first.`);
  }

  const detected = await adapter.detect(request.root, target);
  if (!detected.found) block('provider-not-configured', `No ${target.provider} configuration was found for "${target.id}".`);

  if (read.branch !== null) {
    const context: DeploymentContext = { root: request.root, target, slug: plan.slug, branch: read.branch, commit: read.head };
    const provider = await adapter.plan(context);
    plan.steps = provider.steps;
    blockers.push(...provider.blockers);
    if (provider.requiresPushedBranch) {
      const remote = firstLine(await deps.git.run({ op: 'remote-branch', remote: remoteName(request.project), branch: read.branch }));
      if (remote?.split(/\s+/)[0] !== read.head) {
        block('not-pushed', `${remoteName(request.project)}/${read.branch} is not at ${read.head.slice(0, 12)}. The provider builds what the remote holds.`);
      }
    }
  }

  if (deps.host && plan.slug !== null) {
    plan.ci = await readCiStatus(deps.host, {
      project: request.project, actor: request.actor, slug: plan.slug, commit: read.head,
    });
    const overall = plan.ci.overall;
    if (target.environment === 'staging' && overall !== 'passed') {
      block('ci-not-passed', `CI for this commit is ${overall}. Staging requires passed.`);
    } else if (['failed', 'cancelled', 'pending', 'unknown'].includes(overall)) {
      block('ci-not-passed', `CI for this commit is ${overall}.`);
    } else if (overall === 'unavailable') {
      warnings.push(`CI is unavailable (${plan.ci.reason ?? 'unknown reason'}). The local quality run is the only verification.`);
    }
  } else if (target.environment === 'staging') {
    block('ci-unreadable', 'CI cannot be read for this repository, and staging requires CI to have passed.');
  } else {
    warnings.push('CI cannot be read for this repository. The local quality run is the only verification.');
  }

  plan.digest = planDigest({
    kind: 'deployment', target: target.id, environment: target.environment, provider: target.provider,
    workflow: target.workflow, branch: read.branch, commit: read.head, slug: plan.slug,
  });
  plan.authorization = authorize({
    actor: request.actor,
    capability,
    project: request.project,
    binding: plan.digest,
    ...(request.approval === undefined ? {} : { approval: request.approval }),
  });

  if (blockers.length > 0) return { ...plan, decision: 'blocked' };
  if (plan.authorization.outcome === 'denied') return deny(`${capability} is denied (${plan.authorization.reason}).`);
  const decision = plan.authorization.outcome;
  return { ...plan, decision, executable: decision === 'allowed' };
}

export interface DeploymentExecutionResult {
  outcome: 'dispatched' | 'succeeded' | 'failed' | 'refused';
  code: string | null;
  message: string | null;
  plan: DeploymentPlan;
  reference: string | null;
  startedAt: string;
  finishedAt: string;
}

/**
 * Starts the previewed deployment, or refuses.
 *
 * The plan is rebuilt, compared with the digest the person saw, and the remote ref
 * is checked once more immediately before the provider is called, so a push that
 * landed between preview and execution cannot change what gets deployed.
 */
export async function executeDeployment(
  request: DeploymentRequest,
  deps: DeploymentDependencies,
  expectedDigest: string,
): Promise<DeploymentExecutionResult> {
  const startedAt = new Date().toISOString();
  const plan = await planDeployment(request, deps);
  const done = (outcome: DeploymentExecutionResult['outcome'], code: string | null, message: string | null, reference: string | null = null): DeploymentExecutionResult => ({
    outcome, code, message, plan, reference, startedAt, finishedAt: new Date().toISOString(),
  });

  if (plan.decision === 'denied') return done('refused', 'denied', plan.denial);
  if (plan.decision === 'blocked') return done('refused', 'plan-blocked', plan.blockers[0]?.message ?? 'The plan is blocked.');
  if (plan.digest !== expectedDigest) return done('refused', 'plan-changed', 'The deployment no longer matches the previewed plan. Preview again.');
  if (!plan.executable) return done('refused', 'approval-required', `${plan.capability} needs an approval bound to this exact plan.`);

  const adapter = deps.adapters.find(item => item.provider === plan.target?.provider);
  if (!adapter || !plan.target || plan.branch === null || plan.commit === null) {
    return done('refused', 'no-adapter', 'No adapter can carry out this plan.');
  }
  const remote = firstLine(await deps.git.run({ op: 'remote-branch', remote: remoteName(request.project), branch: plan.branch }));
  const provider = await adapter.plan({ root: request.root, target: plan.target, slug: plan.slug, branch: plan.branch, commit: plan.commit });
  if (provider.requiresPushedBranch && remote?.split(/\s+/)[0] !== plan.commit) {
    return done('refused', 'remote-moved', 'The remote branch moved after the plan was checked. Nothing was deployed.');
  }

  const dispatched = await adapter.execute({
    root: request.root, target: plan.target, slug: plan.slug, branch: plan.branch, commit: plan.commit,
  });
  if (dispatched.outcome === 'failed') {
    return done('failed', dispatched.code ?? 'provider-failed', 'The provider did not accept the deployment.', dispatched.reference);
  }
  return done(dispatched.outcome, null, null, dispatched.reference);
}
