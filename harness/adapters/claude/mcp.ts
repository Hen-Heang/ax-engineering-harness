import { join } from 'node:path';
import { readManifest } from '../../core/manifest/read.js';
import { databaseBindings } from '../../core/database/tool-call.js';
import type { ProjectConfig } from '../../config/project.generated.js';

/**
 * Comparing what this client is configured to connect to with what the project says.
 *
 * A declaration that forbids database access and a client configured with a database
 * MCP server are not a contradiction the declaration can notice on its own: the two
 * live in different files, written at different times, and only one of them is the
 * one that actually starts a server. This module is where they are read side by side.
 *
 * What it can and cannot do is worth being exact about, because the difference is
 * the difference between a safeguard and a decoration:
 *
 * - It can *report*, accurately, that a server the project names as a database
 *   server is configured in this repository while the project switches database
 *   access off. `ax doctor` fails on that finding rather than printing it, which is
 *   the enforcement available to a tool that does not sit in the call path.
 * - It cannot stop the client from starting that server or calling its tools. AX is
 *   not in the client's transport, and a Markdown rule is not a sandbox. Runtime
 *   enforcement of a tool call is Planned, and `decideDatabaseToolCall` is the
 *   boundary it would be built on.
 *
 * It reads names and switches only. A `.mcp.json` server entry routinely carries a
 * connection string, an API key, or an argument vector holding either, so the parsed
 * entry is never looked at: only the keys of `mcpServers` and the two enable lists
 * leave this module. Nothing here starts a server, connects to one, or opens any
 * file outside the two well-known configuration paths.
 */

/** Configuration is read whole under the shared manifest ceiling. */
export const MCP_CONFIG_FILES = ['.mcp.json', '.claude/settings.json', '.claude/settings.local.json'] as const;

/**
 * Whether a configured server would be reachable in this repository.
 *
 * `unapproved` is its own state rather than a kind of disabled: a project server
 * waits for the person to approve it once, which is a click away, so treating it as
 * off would be reporting a safeguard that a single prompt removes.
 */
export type McpServerState = 'enabled' | 'unapproved' | 'disabled';

export interface McpServerStatus {
  /** The server name as configured. Never its command, arguments, or environment. */
  server: string;
  state: McpServerState;
  /** Whether a database binding in the declaration names this server. */
  declared: boolean;
}

export type McpFindingKind =
  /** A declared database server is configured while the project disables the tool. */
  | 'configured-while-disabled'
  /** A declared database server is configured, and the project permits metadata only. */
  | 'configured-and-permitted'
  /** The project binds a server this repository does not configure. */
  | 'declared-not-configured'
  /** A configured server no binding names. AX cannot tell what it reaches. */
  | 'unreviewed-server';

export interface McpFinding {
  kind: McpFindingKind;
  /** `error` is a mismatch between the two files; everything else is an observation. */
  severity: 'error' | 'info';
  server: string;
  message: string;
}

export interface McpInspection {
  /** Absolute paths that existed and were read. */
  sources: string[];
  servers: McpServerStatus[];
  findings: McpFinding[];
  /**
   * Whether a mismatch was found. The caller decides what to do with it; `ax doctor`
   * exits non-zero, which is as close to enforcement as a reporter can get.
   */
  mismatch: boolean;
}

function parse(text: string | null): Record<string, unknown> | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The keys of an object-valued field, and nothing else from it. */
function names(source: Record<string, unknown> | null, field: string): string[] {
  const value = source?.[field];
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.keys(value as Record<string, unknown>)
    : [];
}

function stringList(source: Record<string, unknown> | null, field: string): Set<string> {
  const value = source?.[field];
  return new Set(Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
}

/**
 * Reads this repository's MCP configuration and compares it with the declaration.
 *
 * Absent configuration is not a fault: most repositories have none, and a project
 * that declares bindings for servers a developer has not configured is simply a
 * project whose bindings never match anything.
 */
export async function inspectClaudeMcp(root: string, project: ProjectConfig): Promise<McpInspection> {
  const paths = MCP_CONFIG_FILES.map(file => join(root, ...file.split('/')));
  const read = await Promise.all(paths.map(path => readManifest(path)));
  const [projectFile = null, settings = null, localSettings = null] = read;

  const sources = paths.filter((_, index) => read[index] !== null);

  const configured = names(parse(projectFile), 'mcpServers');
  const parsedSettings = parse(settings);
  const parsedLocal = parse(localSettings);

  /*
   * Both settings files are read together rather than layered, and an enablement
   * anywhere wins over a disablement anywhere. That is deliberately not the client's
   * own precedence: this produces a report, and the failure worth avoiding is the
   * quiet one. A server switched off in somebody's local settings and on in the
   * shared ones is still on for everyone who has no local file, so reporting it is
   * right even where this machine would not start it.
   *
   * `enableAllProjectMcpServers` is honoured as the blanket approval it is, so a
   * repository that sets it is not reported as though every server were still
   * waiting for a person.
   */
  const enabled = new Set([
    ...stringList(parsedSettings, 'enabledMcpjsonServers'),
    ...stringList(parsedLocal, 'enabledMcpjsonServers'),
  ]);
  const disabled = new Set([
    ...stringList(parsedSettings, 'disabledMcpjsonServers'),
    ...stringList(parsedLocal, 'disabledMcpjsonServers'),
  ]);
  const approveAll = parsedLocal?.['enableAllProjectMcpServers'] === true
    || parsedSettings?.['enableAllProjectMcpServers'] === true;

  const bound = new Set(databaseBindings(project).map(binding => binding.server));
  const databaseEnabled = project.tools.database.enabled;

  const servers: McpServerStatus[] = configured.map(server => ({
    server,
    state: approveAll || enabled.has(server)
      ? 'enabled'
      : (disabled.has(server) ? 'disabled' : 'unapproved'),
    declared: bound.has(server),
  }));

  const findings: McpFinding[] = [];

  for (const status of servers) {
    if (!status.declared) {
      /*
       * Reported, never classified. AX has no way to tell from a name whether a
       * server reaches a database, and guessing from one would be the same mistake
       * as guessing from a statement. Saying what was found and who has to decide
       * is the honest form of this finding.
       */
      findings.push({
        kind: 'unreviewed-server',
        severity: 'info',
        server: status.server,
        message: 'Configured here and named by no database binding. AX cannot tell what it reaches; if it reaches a database, bind it or remove it.',
      });
      continue;
    }
    if (status.state === 'disabled') continue;

    if (!databaseEnabled) {
      findings.push({
        kind: 'configured-while-disabled',
        severity: 'error',
        server: status.server,
        message: status.state === 'enabled'
          ? 'Configured and approved here, while the project declares database access disabled. The two disagree; AX is not in the call path and cannot stop it.'
          : 'Configured here and one approval away, while the project declares database access disabled. The two disagree; AX is not in the call path and cannot stop it.',
      });
      continue;
    }
    findings.push({
      kind: 'configured-and-permitted',
      severity: 'info',
      server: status.server,
      message: 'Configured here and bound in the declaration. AX permits metadata reading only, and enforcement of an actual tool call is Planned rather than implemented.',
    });
  }

  for (const server of bound) {
    if (servers.some(status => status.server === server)) continue;
    findings.push({
      kind: 'declared-not-configured',
      severity: 'info',
      server,
      message: 'Bound in the declaration and not configured here, so no call can name it.',
    });
  }

  return {
    sources,
    servers,
    findings,
    mismatch: findings.some(finding => finding.severity === 'error'),
  };
}
