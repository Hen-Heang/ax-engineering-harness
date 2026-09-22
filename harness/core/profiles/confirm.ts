import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { readPackageManifest } from '../manifest/read.js';
import type { BuildSystemId } from '../buildsystem/detect.js';
import type { ProfileDefinition } from '../../config/profile.generated.js';

/**
 * Telling two profiles apart when they serve the same build system.
 *
 * A manifest identifies a build system, and for Maven or Gradle that is usually the
 * whole answer: a `pom.xml` means Maven, and one profile serves it. For Node it is
 * not. Every Node repository has a `package.json`, so treating that as a Next.js
 * signal would label an Express API, a CLI, and a library as Next.js applications —
 * and the profile picked that way would then supply architecture assumptions about
 * the App Router to a project that has no router at all. Recommending a stack
 * profile on no evidence is the detection equivalent of calling an unrun gate a pass.
 *
 * So a profile may declare what would confirm it: package names to look up in the
 * manifest's dependency maps, or files to look for in the build root. The signals
 * live in profile data, because they are stack facts and stack facts belong to
 * profiles.
 *
 * Two boundaries hold. Confirmation is evidence, not proof: `next` appearing in a
 * dependency map does not prove Next.js is installed, builds, or is used, and its
 * absence does not prove a repository is not a Next.js project. And confirmation
 * only ever *recommends* — an explicitly chosen profile is a decision a person made,
 * so a missing signal is reported to them rather than used to overrule them.
 */

export type ConfirmationStatus =
  /** The profile declared signals and at least one of them is present. */
  | 'confirmed'
  /** The profile declared signals and none of them is present. */
  | 'unconfirmed'
  /** The profile declared no signals, so the manifest is the whole evidence. */
  | 'not-required';

export interface ConfirmationReport {
  profile: string;
  buildSystem: BuildSystemId;
  status: ConfirmationStatus;
  /** Signals that were present, written the way they were looked for. */
  found: string[];
  /** Every signal that was looked for, so a person can check the judgement. */
  looked: string[];
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/**
 * Evaluates one profile's confirmation signals for one build system at one root.
 * Reads a bounded manifest and stats files; runs nothing and recurses nowhere.
 */
export async function confirmProfile(
  profile: ProfileDefinition,
  buildSystem: BuildSystemId,
  root: string,
): Promise<ConfirmationReport> {
  const confirm = profile.buildSystems?.[buildSystem]?.confirm;
  const base = { profile: profile.id, buildSystem };
  if (!confirm) return { ...base, status: 'not-required', found: [], looked: [] };

  const looked: string[] = [];
  const found: string[] = [];

  const files = confirm.files ?? [];
  const dependencies = confirm.dependencies ?? [];

  for (const file of files) {
    looked.push(file);
    if (await isFile(join(root, file))) found.push(file);
  }

  if (dependencies.length > 0) {
    for (const name of dependencies) looked.push(`${name} (dependency)`);
    // Read once, whatever the list length. A manifest that is absent, too large, or
    // unparseable yields no dependency signal rather than an error.
    const manifest = await readPackageManifest(join(root, 'package.json'));
    if (manifest) {
      for (const name of dependencies) {
        if (manifest.dependencies.has(name)) found.push(`${name} (dependency)`);
      }
    }
  }

  return { ...base, status: found.length > 0 ? 'confirmed' : 'unconfirmed', found, looked };
}
