import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { loadProject, planQuality, resolveProject } from '@ax-harness/core';
import { checkProjectRoot, sameRoot } from './roots';

export async function verificationPlan(root: string, dataHome: string) {
  const checked = await checkProjectRoot(root, dataHome);
  if (!checked.ok || !sameRoot(root, checked.root)) {
    return { ok: false as const, message: 'The registered project folder is unavailable.' };
  }

  const directory = join(checked.root, '.ax');
  const declaration = join(directory, 'project.yaml');
  try {
    const folder = await lstat(directory);
    if (!folder.isDirectory() || folder.isSymbolicLink()) {
      return { ok: false as const, message: 'Use a local .ax directory inside the project.' };
    }
    const file = await lstat(declaration);
    if (!file.isFile() || file.isSymbolicLink() || file.size > 128 * 1024) {
      return { ok: false as const, message: 'The quality declaration must be a local file no larger than 128 KiB.' };
    }
    const loaded = await loadProject(declaration);
    if (loaded.valid) {
      const resolved = await resolveProject(loaded.config, { root: checked.root });
      if (resolved.valid) {
        return {
          ok: true as const,
          root: checked.root,
          gates: planQuality(resolved.resolved).filter(gate => gate.readiness !== 'not-applicable'),
        };
      }
    }
    return { ok: false as const, message: 'Check the project declaration with AX CLI before running quality gates.' };
  } catch (error) {
    return {
      ok: false as const,
      message: (error as NodeJS.ErrnoException).code === 'ENOENT'
        ? 'No quality declaration at .ax/project.yaml.'
        : 'The quality declaration could not be read.',
    };
  }
}
