import { Ajv } from 'ajv';
import schema from '../../schemas/database-policy.schema.json' with { type: 'json' };
import defaultDatabasePolicy from '../../policies/default/database-policy.json' with { type: 'json' };
import type { DatabasePolicyDefinition } from '../../config/database-policy.generated.js';

/**
 * The database safety matrix: what may be proposed against which environment.
 *
 * This is a contract, not a connection. Nothing in this module or the one beside it
 * opens a socket, reads a credential, builds a statement, or starts a process, and
 * no executor for database operations exists anywhere in the harness. A decision
 * taken here constrains a caller that asks; it constrains nothing that does not.
 */

const validateSchema = new Ajv({ allErrors: true, strict: true })
  .compile<DatabasePolicyDefinition>(schema);

export type DatabaseRule = DatabasePolicyDefinition['rules'][number];
export type DatabaseOperation = DatabaseRule['operation'];
export type DatabaseEnvironment = DatabaseRule['environment'];
export type DatabaseDecisionKind = DatabaseRule['decision'];

/** Ordered from the least to the most consequential, which is how they are rendered. */
export const DATABASE_OPERATIONS: readonly DatabaseOperation[] = [
  'metadata_read', 'data_read', 'data_write', 'schema_change', 'destructive',
];

/** Ordered by how much of somebody else's work an environment carries. */
export const DATABASE_ENVIRONMENTS: readonly DatabaseEnvironment[] = [
  'local', 'test', 'staging', 'production',
];

function load(source: unknown): DatabasePolicyDefinition {
  if (!validateSchema(source)) {
    throw new Error('The built-in database policy does not satisfy the database policy schema.');
  }
  return source;
}

export const databasePolicy: DatabasePolicyDefinition = load(defaultDatabasePolicy);

function key(operation: string, environment: string): string {
  return `${operation}\u0000${environment}`;
}

const byOperationAndEnvironment = new Map<string, DatabaseRule>(
  databasePolicy.rules.map(rule => [key(rule.operation, rule.environment), rule]),
);

/*
 * A gap or a duplicate is refused at load rather than at lookup.
 *
 * The evaluator already fails closed on a missing rule, so this is not what makes the
 * matrix safe. It is what makes an incomplete matrix impossible to ship: a policy
 * that silently lost a row would otherwise deny correctly in production and be
 * discovered only by someone wondering why a legitimate request never succeeds.
 */
if (byOperationAndEnvironment.size !== databasePolicy.rules.length) {
  throw new Error('The built-in database policy declares the same operation and environment twice.');
}
for (const operation of DATABASE_OPERATIONS) {
  for (const environment of DATABASE_ENVIRONMENTS) {
    if (!byOperationAndEnvironment.has(key(operation, environment))) {
      throw new Error(`The built-in database policy has no rule for ${operation} in ${environment}.`);
    }
  }
}

export function isDatabaseOperation(value: string): value is DatabaseOperation {
  return (DATABASE_OPERATIONS as readonly string[]).includes(value);
}

export function isDatabaseEnvironment(value: string): value is DatabaseEnvironment {
  return (DATABASE_ENVIRONMENTS as readonly string[]).includes(value);
}

/**
 * The rule for one operation in one environment, or undefined when either is outside
 * the vocabulary. Returning undefined rather than a permissive default is the point:
 * a caller that cannot find a rule has no answer, which is not the same as a yes.
 */
export function getDatabaseRule(
  operation: string,
  environment: string,
): DatabaseRule | undefined {
  return byOperationAndEnvironment.get(key(operation, environment));
}

/**
 * The capability an operation is spent against, in the vocabulary that already exists.
 *
 * Only metadata reading is a separate capability; everything that touches rows or
 * structure is `database_write`, which the built-in policy denies to every agent.
 * Mapping it this way is deliberate: the matrix can narrow what v1 already permits
 * and can never widen it, so adding an environment here cannot quietly create a
 * route to a write that the capability policy refuses.
 */
export function capabilityForOperation(operation: DatabaseOperation): string {
  return operation === 'metadata_read' ? 'database_metadata' : 'database_write';
}
