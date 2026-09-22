import { authorize, type Actor, type AuthorizationDecision } from '../permissions/authorize.js';
import {
  capabilityForOperation, getDatabaseRule, isDatabaseEnvironment, isDatabaseOperation,
  type DatabaseEnvironment, type DatabaseOperation, type DatabaseRule,
} from './policy.js';
import type { DatabaseTarget, ProjectConfig } from '../../config/project.generated.js';

/**
 * Deciding whether a proposed database operation may be carried out.
 *
 * This is a pure function of the request, the built-in matrix, and the project
 * declaration. It opens no connection, reads no credential, builds no statement, and
 * starts no process; there is no import here that could. A decision constrains a
 * caller that asks for one, and nothing else — which is the whole of what this
 * milestone claims, because the harness has no database executor to constrain.
 *
 * The rule throughout is that nothing not explicitly permitted is permitted. A verb
 * outside the vocabulary, a target the project never declared, a missing rule, or an
 * approval granted for something else all end in a denial rather than a fallback.
 */

export type DatabaseOutcome = 'allowed' | 'requires-approval' | 'denied';

export type DatabaseDenialReason =
  /** The proposed verb is outside the five categories. */
  | 'unknown-operation'
  /** No target of that name is declared, so there is nothing to decide about. */
  | 'unknown-target'
  /** Several declared targets share the name; which one was meant is unknowable. */
  | 'ambiguous-target'
  /** The declared target names an environment outside the vocabulary. */
  | 'unknown-environment'
  /** The matrix covers no such operation and environment. */
  | 'no-rule'
  /** The matrix denies it outright, and no approval changes that. */
  | 'policy-denies'
  /** The rule applies only to a target declared disposable, and this one is not. */
  | 'target-not-disposable'
  /** The project permits metadata only, whatever the matrix says about the rest. */
  | 'project-mode-forbids'
  /** The capability layer refuses: the tool is off, the role lacks it, or v1 denies it. */
  | 'capability-denied';

/** Why an approval did not settle a request that needs one. */
export type DatabaseApprovalGap =
  /** None was supplied. */
  | 'approval-absent'
  /** One was supplied for a different operation, target, environment, or by nobody. */
  | 'approval-mismatch';

/**
 * A human approval for one database operation.
 *
 * It names the operation, the target, and that target's environment together. All
 * three are compared, so an approval reviewed for reading rows from a staging replica
 * cannot be replayed to write to it, to read a different database, or to reach the
 * same name after somebody moved it to another environment. There is deliberately no
 * identifier that would let one approval stand for a category of actions.
 */
export interface DatabaseApproval {
  operation: string;
  target: string;
  environment: string;
  grantedBy: string;
  /** ISO 8601 instant. An approval nobody can date is not an approval. */
  grantedAt: string;
}

export interface DatabaseOperationRequest {
  actor: Actor;
  /** Deliberately a string: an unrecognised verb must be denied, never coerced. */
  operation: string;
  /**
   * The identifier of a target the project declares. A request names a target; it
   * cannot describe one. Environment and disposability are read from the declaration
   * a person maintains, so neither a generated plan nor a prompt can assert that the
   * database it wants to drop happens to be a disposable test one.
   */
  target: string;
  project: ProjectConfig;
  /** Explicit and per-request, so nothing is approved by a flag left set elsewhere. */
  approval?: DatabaseApproval;
}

interface Settled {
  operation: DatabaseOperation;
  environment: DatabaseEnvironment;
  target: DatabaseTarget;
  rule: DatabaseRule;
  capability: string;
}

export type DatabaseDecision =
  | (Settled & { outcome: 'allowed'; reason: 'policy-allows' | 'approval-covers'; explanation: string })
  | (Settled & { outcome: 'requires-approval'; reason: DatabaseApprovalGap; explanation: string })
  | {
      outcome: 'denied';
      reason: DatabaseDenialReason;
      explanation: string;
      operation: DatabaseOperation | null;
      environment: DatabaseEnvironment | null;
      target: DatabaseTarget | null;
      rule: DatabaseRule | null;
      capability: string | null;
    };

function denied(
  reason: DatabaseDenialReason,
  explanation: string,
  known: Partial<Settled> = {},
): DatabaseDecision {
  return {
    outcome: 'denied',
    reason,
    explanation,
    operation: known.operation ?? null,
    environment: known.environment ?? null,
    target: known.target ?? null,
    rule: known.rule ?? null,
    capability: known.capability ?? null,
  };
}

/**
 * Whether an approval covers this exact request.
 *
 * Every field is compared, because an approval that matched on fewer would be an
 * approval for a class of operations rather than for the one a person reviewed.
 *
 * Exported so the binding can be tested as the contract it is. Under v1 no valid
 * declaration reaches the step that calls it — the metadata-only ceiling refuses
 * every operation the matrix would send here first — so testing it only through
 * `evaluateDatabaseOperation` would leave the rule that makes an approval
 * non-transferable unexercised until the day somebody raises that ceiling.
 */
export function databaseApprovalCovers(
  approval: DatabaseApproval | undefined,
  operation: DatabaseOperation,
  target: string,
  environment: DatabaseEnvironment,
): boolean {
  if (!approval) return false;
  if (approval.operation !== operation) return false;
  if (approval.target !== target) return false;
  if (approval.environment !== environment) return false;
  if (approval.grantedBy.trim().length === 0) return false;
  return Number.isFinite(Date.parse(approval.grantedAt));
}

/**
 * Decides one proposed database operation.
 *
 * The order is the matrix first, then the layers that can only narrow it further: the
 * project's own metadata-only ceiling, and the capability policy that already governs
 * every other tool. Arranged this way, a denial names the reason that would still
 * apply if everything after it were satisfied, and no addition to the matrix can
 * widen what v1 permits — `database_write` is denied to every agent, and every
 * operation but `metadata_read` is spent against it.
 */
export function evaluateDatabaseOperation(request: DatabaseOperationRequest): DatabaseDecision {
  if (!isDatabaseOperation(request.operation)) {
    return denied('unknown-operation', 'The proposed operation is not one of the five declared categories.');
  }
  const operation = request.operation;
  const capability = capabilityForOperation(operation);

  /*
   * The target is resolved from the declaration rather than taken from the request,
   * so the environment a decision turns on is one a person wrote down. A name nothing
   * declares, or one declared twice, leaves the question unanswerable — and an
   * unanswerable question is denied, not guessed.
   */
  const declared = request.project.tools.database.targets ?? [];
  const matches = declared.filter(candidate => candidate.id === request.target);
  if (matches.length === 0) {
    return denied('unknown-target', 'The project declares no database target of that name.', { operation, capability });
  }
  if (matches.length > 1) {
    return denied('ambiguous-target', 'The project declares that database target more than once, so which was meant is unknowable.', { operation, capability });
  }
  const target = matches[0] as DatabaseTarget;

  if (!isDatabaseEnvironment(target.environment)) {
    return denied('unknown-environment', 'The declared target names an environment outside the vocabulary.', { operation, target, capability });
  }
  const environment = target.environment;

  const rule = getDatabaseRule(operation, environment);
  if (!rule) {
    return denied('no-rule', 'The database policy states no rule for that operation in that environment.', { operation, environment, target, capability });
  }

  const settled = { operation, environment, target, rule, capability };

  if (rule.decision === 'deny') {
    return denied('policy-denies', rule.reason, settled);
  }

  /*
   * Disposability gates the rule before anything else can satisfy it. Checked here
   * rather than folded into the approval step because it is a fact about the target,
   * not about who asked: a person cannot approve their way onto a database that is
   * not disposable when the rule requires one that is.
   */
  if (rule.requiresDisposableTarget && !target.disposable) {
    return denied('target-not-disposable', 'The rule applies only to a target declared disposable, and this one is not.', settled);
  }

  /*
   * The project's own ceiling. `mode` is metadata-only in v1, and it is checked
   * rather than assumed, because the declaration is a separate authority from the
   * matrix and the narrower of the two governs.
   */
  if (request.project.tools.database.mode === 'metadata-only' && operation !== 'metadata_read') {
    return denied('project-mode-forbids', 'The project declares metadata-only database access, so nothing that reads or changes data is permitted.', settled);
  }

  /*
   * The existing capability layer, consulted last and never bypassed. It carries the
   * tool switch, the role's own definition, and v1's denial of `database_write` to
   * every agent. A decision that got this far is still refused if that layer says so.
   */
  const authorization: AuthorizationDecision = authorize({
    actor: request.actor,
    capability,
    project: request.project,
  });
  if (authorization.outcome === 'denied') {
    return denied('capability-denied', `The capability policy refuses ${capability}: ${authorization.reason}.`, settled);
  }

  const needsApproval = rule.decision === 'require_approval' || authorization.outcome === 'requires-approval';
  if (!needsApproval) {
    return { ...settled, outcome: 'allowed', reason: 'policy-allows', explanation: rule.reason };
  }

  if (databaseApprovalCovers(request.approval, operation, request.target, environment)) {
    return {
      ...settled,
      outcome: 'allowed',
      reason: 'approval-covers',
      explanation: 'A human approval naming this operation, target and environment was supplied.',
    };
  }
  return {
    ...settled,
    outcome: 'requires-approval',
    reason: request.approval ? 'approval-mismatch' : 'approval-absent',
    explanation: request.approval
      ? 'The approval supplied was granted for a different operation, target, or environment.'
      : rule.reason,
  };
}

/** Convenience for call sites that only need to proceed or not. */
export function isDatabaseOperationAllowed(decision: DatabaseDecision): boolean {
  return decision.outcome === 'allowed';
}
