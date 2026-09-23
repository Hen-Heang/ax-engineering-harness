import { Ajv } from 'ajv';
import schema from '../schemas/project.schema.json' with { type: 'json' };
import type { ProjectConfig } from './project.generated.js';

export interface ConfigIssue {
  path: string;
  code: string;
  message: string;
}

export type ValidationResult =
  | { valid: true; config: ProjectConfig }
  | { valid: false; issues: ConfigIssue[] };

const validateSchema = new Ajv({ allErrors: true, strict: true }).compile<ProjectConfig>(schema);

const gateCommands = {
  build: 'build', lint: 'lint', typecheck: 'typecheck', tests: 'test',
  integration_tests: 'integration_test', security: 'security',
} as const;

function schemaIssues(input: unknown): ConfigIssue[] {
  if (validateSchema(input)) return [];
  return (validateSchema.errors ?? []).map(error => ({
    path: error.instancePath || '/',
    code: `schema.${error.keyword}`,
    // Do not include configuration values or Ajv params in diagnostics.
    message: error.message ?? 'Invalid configuration field.',
  }));
}

function contextIssues(config: ProjectConfig): ConfigIssue[] {
  if (Object.keys(config.context).length > 0 && !config.tools.docs.enabled) {
    return [{ path: '/tools/docs/enabled', code: 'context.docs_disabled',
      message: 'Context references require the documentation capability to be enabled.' }];
  }
  return [];
}

/**
 * Declaration-level checks on the database MCP bindings.
 *
 * A binding is what lets a tool call be recognised, so a binding that refers to
 * nothing is worse than no binding: it would be read as coverage that does not
 * exist. The evaluator denies an undeclared target at decision time as well — this
 * is the earlier of the two checks, not the only one.
 *
 * Bindings are deliberately *not* refused when the database tool is switched off. A
 * project that names its database servers while keeping access disabled is exactly
 * the case an adapter needs in order to notice that one of them is configured in the
 * client anyway, and refusing the declaration would take that away.
 */
function databaseIssues(config: ProjectConfig): ConfigIssue[] {
  const bindings = config.tools.database.mcp ?? [];
  if (bindings.length === 0) return [];

  const issues: ConfigIssue[] = [];
  const declared = new Set((config.tools.database.targets ?? []).map(target => target.id));
  const seenServers = new Set<string>();

  bindings.forEach((binding, index) => {
    const path = `/tools/database/mcp/${index}`;
    if (!declared.has(binding.target)) {
      issues.push({ path: `${path}/target`, code: 'database.mcp_target_unknown',
        message: 'A database MCP binding must name a target the project declares.' });
    }
    if (seenServers.has(binding.server)) {
      issues.push({ path: `${path}/server`, code: 'database.mcp_server_duplicate',
        message: 'A database MCP server may be bound once; two bindings make the applicable one unknowable.' });
    }
    seenServers.add(binding.server);

    const seenTools = new Set<string>();
    binding.tools.forEach((tool, position) => {
      if (seenTools.has(tool.name)) {
        issues.push({ path: `${path}/tools/${position}/name`, code: 'database.mcp_tool_duplicate',
          message: 'A tool may be declared once per server; two declarations make what it does unknowable.' });
      }
      seenTools.add(tool.name);
    });
  });
  return issues;
}

/**
 * Declaration-level checks on deployment targets.
 *
 * `ax deploy` looks a target up by identifier, so two targets sharing one would make
 * which of them a person approved unknowable. A workflow provider without a workflow
 * names nothing that could be dispatched, which is a declaration that only looks
 * complete. Both are refused here, and the deployment planner refuses them again.
 */
function deliveryIssues(config: ProjectConfig): ConfigIssue[] {
  const targets = config.delivery?.deployment?.targets ?? [];
  const issues: ConfigIssue[] = [];
  const seen = new Set<string>();
  targets.forEach((target, index) => {
    const path = `/delivery/deployment/targets/${index}`;
    if (seen.has(target.id)) {
      issues.push({ path: `${path}/id`, code: 'delivery.target_duplicate',
        message: 'A deployment target identifier may be declared once.' });
    }
    seen.add(target.id);
    if (target.provider === 'github-actions' && target.workflow === undefined) {
      issues.push({ path: `${path}/workflow`, code: 'delivery.workflow_required',
        message: 'A github-actions target must name the workflow file it dispatches.' });
    }
  });
  return issues;
}

function commandIssues(config: ProjectConfig): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  for (const [gate, command] of Object.entries(gateCommands)) {
    if (config.quality[gate as keyof typeof gateCommands] && !config.commands[command]) {
      issues.push({ path: `/commands/${command}`, code: 'command.required',
        message: 'An enabled quality gate requires an explicit command.' });
    }
  }
  return issues;
}

/**
 * Profile-independent validation for a declaration as written. Command completeness is
 * deliberately not checked here, because a profile may still supply defaults. Nothing
 * that reaches execution may stop at this check; run validateProject on the resolved
 * configuration to keep the final guarantee.
 */
export function validateDeclaration(input: unknown): ValidationResult {
  const issues = schemaIssues(input);
  if (issues.length) return { valid: false, issues };
  const config = input as ProjectConfig;
  const semantic = [...contextIssues(config), ...databaseIssues(config), ...deliveryIssues(config)];
  return semantic.length ? { valid: false, issues: semantic } : { valid: true, config };
}

/**
 * Full validation, including the rule that every enabled quality gate has a command.
 * Applied to a resolved configuration this is the authoritative check; a profile can
 * fill a missing command but can never satisfy this check by weakening it.
 * Validates data without mutating it or executing anything.
 */
export function validateProject(input: unknown): ValidationResult {
  const declaration = validateDeclaration(input);
  if (!declaration.valid) return declaration;
  const issues = commandIssues(declaration.config);
  return issues.length ? { valid: false, issues } : declaration;
}
