import { open } from 'node:fs/promises';

/**
 * Reading a project manifest without interpreting one.
 *
 * Several parts of the harness need to look at a `package.json` or a `pom.xml`:
 * the doctor, to notice a project can do more than it declares; adoption, to build
 * a declaration that describes the project rather than only its profile; and profile
 * confirmation, to tell two profiles apart. They all need the same two guarantees,
 * so the guarantees live here rather than in each caller.
 *
 * The first is a byte ceiling. A manifest is read whole, and a repository can contain
 * a file of any size under any name, so the read is bounded before it starts.
 *
 * The second is that reading is not evaluating. A `package.json` is parsed as JSON
 * to look up names. A `pom.xml` or a Gradle build script is only ever searched as
 * text. No build file is executed, and nothing here resolves a dependency, consults
 * a lockfile, or looks at an installed tree.
 */

/** Manifests are read whole, so the read is bounded. */
export const MAX_MANIFEST_BYTES = 1024 * 1024;

/** Reads a manifest under the byte ceiling. Returns null when absent or too large. */
export async function readManifest(path: string): Promise<string | null> {
  let handle;
  try {
    handle = await open(path, 'r');
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_MANIFEST_BYTES) return null;
    const buffer = Buffer.alloc(stat.size);
    let total = 0;
    while (total < buffer.length) {
      const { bytesRead } = await handle.read(buffer, total, buffer.length - total, null);
      if (!bytesRead) break;
      total += bytesRead;
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(buffer.subarray(0, total));
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}

function record(source: unknown, key: string): Record<string, unknown> {
  if (!source || typeof source !== 'object' || !(key in source)) return {};
  const value = (source as Record<string, unknown>)[key];
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

/** The dependency maps a package manifest declares. Never a lockfile or node_modules. */
export const DEPENDENCY_FIELDS = [
  'dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies',
] as const;

export interface PackageManifest {
  /** Script names mapped to their command strings. */
  scripts: Record<string, unknown>;
  /** Every package name declared across the dependency maps. */
  dependencies: Set<string>;
  /**
   * Whether the manifest declares npm workspaces. Evidence of a monorepo layout, and
   * nothing more: no workspace path is read, resolved, or followed.
   */
  workspaces: boolean;
}

/** Parses a package manifest for names only. Returns null when it is absent or unparseable. */
export async function readPackageManifest(path: string): Promise<PackageManifest | null> {
  const source = await readManifest(path);
  if (source === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return null;
  }
  const dependencies = new Set<string>();
  for (const field of DEPENDENCY_FIELDS) {
    for (const name of Object.keys(record(parsed, field))) dependencies.add(name);
  }
  return {
    scripts: record(parsed, 'scripts'),
    dependencies,
    workspaces: declaresWorkspaces(parsed),
  };
}

/**
 * Whether a manifest declares at least one workspace.
 *
 * npm accepts an array of patterns, and Yarn and Bolt accept an object with a
 * `packages` array. Both spellings mean the same thing here and neither is followed
 * any further. What matters is that the field being *present* is not the question:
 * `"workspaces": {"packages": []}` declares no workspaces, and reporting it as a
 * monorepo would put a claim about a repository's shape on an empty list.
 */
function declaresWorkspaces(parsed: unknown): boolean {
  const declared = parsed && typeof parsed === 'object'
    ? (parsed as Record<string, unknown>).workspaces
    : undefined;
  if (Array.isArray(declared)) return declared.length > 0;
  if (!declared || typeof declared !== 'object') return false;
  const packages = (declared as Record<string, unknown>).packages;
  return Array.isArray(packages) && packages.length > 0;
}
