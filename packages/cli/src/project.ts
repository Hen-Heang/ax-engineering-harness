import { dirname, resolve } from 'node:path';
import {
  loadProject, resolveProject,
  type ConfigIssue, type ResolvedProject,
} from '@ax-harness/core';
import { EXIT, type ExitCode, type Io } from './io.js';

/**
 * Loading and resolving the declaration every project-scoped command starts from.
 *
 * The root is the declaration's grandparent directory, because a declaration lives at
 * `<root>/.ax/project.yaml`. Deriving it rather than accepting it separately keeps a
 * project from being validated against somebody else's tree.
 */

export const DEFAULT_DECLARATION = '.ax/project.yaml';

export type Loaded =
  | { ok: true; resolved: ResolvedProject; root: string; file: string }
  | { ok: false; issues: ConfigIssue[] };

export async function loadResolved(argument: string | undefined): Promise<Loaded> {
  const file = resolve(argument ?? DEFAULT_DECLARATION);
  const root = resolve(dirname(file), '..');
  const loaded = await loadProject(file);
  if (!loaded.valid) return { ok: false, issues: loaded.issues };
  const resolution = await resolveProject(loaded.config, { root });
  if (!resolution.valid) return { ok: false, issues: resolution.issues };
  return { ok: true, resolved: resolution.resolved, root, file };
}

/** Reports configuration issues on stderr and yields the failure exit code. */
export function reportIssues(io: Io, issues: readonly ConfigIssue[]): ExitCode {
  for (const issue of issues) io.err(`${issue.path} [${issue.code}] ${issue.message}`);
  return EXIT.failure;
}
