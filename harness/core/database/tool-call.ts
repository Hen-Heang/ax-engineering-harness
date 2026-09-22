import { evaluateDatabaseOperation, type DatabaseApproval, type DatabaseDecision, type DatabaseOutcome } from './evaluate.js';
import type { Actor } from '../permissions/authorize.js';
import type { DatabaseMcpServer, DatabaseMcpTool, ProjectConfig } from '../../config/project.generated.js';

/**
 * The boundary a database tool call has to pass before anything may act on it.
 *
 * Phase 15 wrote the decision; this is the point of access it attaches to. A caller
 * that has a tool call in hand — a name, a server, and whatever arguments came with
 * it — asks here, and what comes back is a decision about *that call* rather than
 * about an operation somebody already classified.
 *
 * Two properties are the whole design.
 *
 * The first is that recognition is an allowlist and never an interpretation. A call
 * is matched against the servers and tool names the project declared, and anything
 * outside that list is denied. No argument *value* is read, parsed, matched against
 * a pattern, or classified — there is no branch below that looks at one. That is
 * deliberate: the only way to tell from a string whether a statement reads or writes
 * is to understand it, keyword matching does not understand it, and a classifier
 * that is wrong once is worse than no access at all. Where a call cannot be
 * recognised from the declaration alone, it is refused rather than guessed.
 *
 * The second is that this narrows and never widens. Recognition produces an
 * operation and a target, and both are then handed to the evaluator that already
 * exists, so the matrix, the project's metadata-only ceiling, and the capability
 * policy all still decide. Nothing here can approve anything; it can only fail to
 * reach the thing that might.
 *
 * It opens no connection, starts no process, and reads no file. Nothing calls it
 * from a running agent yet, because the harness has no MCP client: it constrains the
 * caller that asks, which today means the tests and anything a future connector is
 * built to route through.
 */

/** Why a call was refused before any policy could be consulted. */
export type DatabaseToolCallRefusal =
  /** The value is not a tool call: wrong shape, wrong types, or unknown fields. */
  | 'malformed-call'
  /** The project declares no database MCP server, so no call can be recognised. */
  | 'no-bindings'
  /** No binding names that server. */
  | 'server-not-declared'
  /** The binding names no such tool. */
  | 'tool-not-declared'
  /** A server or a tool is declared twice, so what was meant is unknowable. */
  | 'ambiguous-binding'
  /** The call carries an argument the binding does not list. */
  | 'argument-not-declared';

/** A tool call, once it has been recognised as one. Values are carried, never read. */
export interface DatabaseToolCall {
  server: string;
  tool: string;
  /** Argument names only are ever compared; the values are kept for the record. */
  arguments: Record<string, unknown>;
}

export type DatabaseToolCallDecision =
  | {
      outcome: 'denied';
      refusal: DatabaseToolCallRefusal;
      explanation: string;
      /** Present when the shape parsed but nothing declared it. */
      call: DatabaseToolCall | null;
      decision: null;
    }
  | {
      outcome: DatabaseOutcome;
      refusal: null;
      explanation: string;
      call: DatabaseToolCall;
      /** The full decision from the evaluator, carrying its own reason. */
      decision: DatabaseDecision;
    };

export interface DatabaseToolCallRequest {
  actor: Actor;
  /**
   * Deliberately `unknown`. A tool call arrives from outside — from a client, a
   * model, or a transport — so it is data of unverified shape until this module
   * has established otherwise, and typing it as anything else would move the
   * check somewhere nobody performs it.
   */
  call: unknown;
  project: ProjectConfig;
  approval?: DatabaseApproval;
}

/** Names are compared, so they are bounded rather than unbounded strings. */
const MAX_NAME_LENGTH = 64;

const CALL_FIELDS = new Set(['server', 'tool', 'arguments']);

function isName(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= MAX_NAME_LENGTH
    && !/[\u0000-\u001f\u007f]/.test(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Recognises a value as a tool call, or does not.
 *
 * An unknown field is a refusal rather than something to ignore. A call carrying a
 * field this version does not know about is a call this version does not understand,
 * and the safe reading of a message you do not understand is not to act on it.
 *
 * Exported because a caller may want to know whether it holds a well-formed call
 * before asking what may be done with it.
 */
export function parseDatabaseToolCall(input: unknown): DatabaseToolCall | null {
  if (!isPlainObject(input)) return null;
  for (const field of Object.keys(input)) {
    if (!CALL_FIELDS.has(field)) return null;
  }
  if (!isName(input['server']) || !isName(input['tool'])) return null;

  const args = input['arguments'];
  if (args === undefined || args === null) {
    return { server: input['server'], tool: input['tool'], arguments: {} };
  }
  if (!isPlainObject(args)) return null;
  return { server: input['server'], tool: input['tool'], arguments: { ...args } };
}

function denied(
  refusal: DatabaseToolCallRefusal,
  explanation: string,
  call: DatabaseToolCall | null = null,
): DatabaseToolCallDecision {
  return { outcome: 'denied', refusal, explanation, call, decision: null };
}

/** The bindings a declaration carries. Absent means none, which permits nothing. */
export function databaseBindings(project: ProjectConfig): readonly DatabaseMcpServer[] {
  return project.tools.database.mcp ?? [];
}

/**
 * Decides one database tool call.
 *
 * Recognition comes first and is purely a lookup; policy comes second and is the
 * evaluator that already governs every database decision. Arranged this way, a call
 * that is denied for being unrecognised says so, and a call that is recognised is
 * still subject to every ceiling that would have applied had a person proposed the
 * same operation by hand.
 */
export function decideDatabaseToolCall(request: DatabaseToolCallRequest): DatabaseToolCallDecision {
  const call = parseDatabaseToolCall(request.call);
  if (!call) {
    return denied('malformed-call', 'The value is not a well-formed tool call, so nothing about it can be decided.');
  }

  const bindings = databaseBindings(request.project);
  if (bindings.length === 0) {
    return denied('no-bindings', 'The project declares no database MCP server, so no tool call can be recognised.', call);
  }

  const servers = bindings.filter(binding => binding.server === call.server);
  if (servers.length === 0) {
    return denied('server-not-declared', 'No binding names that MCP server.', call);
  }
  if (servers.length > 1) {
    return denied('ambiguous-binding', 'That MCP server is declared more than once, so which binding applies is unknowable.', call);
  }
  const binding = servers[0] as DatabaseMcpServer;

  const tools = binding.tools.filter(tool => tool.name === call.tool);
  if (tools.length === 0) {
    return denied('tool-not-declared', 'The binding for that server does not list that tool.', call);
  }
  if (tools.length > 1) {
    return denied('ambiguous-binding', 'That tool is declared more than once for the server, so what it does is unknowable.', call);
  }
  const tool = tools[0] as DatabaseMcpTool;

  /*
   * Argument *names* are compared against the declared list; an absent list means
   * none, so a call carrying anything is refused. The values are never examined.
   * This is what stands in for the SQL classification this milestone refuses to
   * attempt: a tool that takes a statement can only be reached by declaring the
   * argument that carries it, which is a decision a person makes in writing and a
   * reviewer can see, rather than a guess made per call from the statement's text.
   */
  const permitted = new Set(tool.arguments ?? []);
  for (const name of Object.keys(call.arguments)) {
    if (!permitted.has(name)) {
      return denied('argument-not-declared', `The binding does not list the argument ${name} for that tool.`, call);
    }
  }

  /*
   * Handed to the evaluator rather than decided here. The operation comes from the
   * binding and the target from the declaration, so neither can be asserted by the
   * call; from this point the decision is the same one a proposed operation gets.
   */
  const decision = evaluateDatabaseOperation({
    actor: request.actor,
    operation: tool.operation,
    target: binding.target,
    project: request.project,
    ...(request.approval === undefined ? {} : { approval: request.approval }),
  });

  return { outcome: decision.outcome, refusal: null, explanation: decision.explanation, call, decision };
}

/** Convenience for call sites that only need to proceed or not. */
export function isDatabaseToolCallAllowed(decision: DatabaseToolCallDecision): boolean {
  return decision.outcome === 'allowed';
}
