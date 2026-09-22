import { createRequire } from 'node:module';

/**
 * The CLI version, read from the package manifest rather than written twice.
 *
 * The manifest sits one directory above this module in both layouts the CLI runs
 * from — `src/version.ts` under tsx during development, and `dist/version.js` once
 * built — so a single relative path serves both without probing the filesystem.
 */
const manifest = createRequire(import.meta.url)('../package.json') as {
  version?: unknown;
};

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

export const CLI_VERSION = text(manifest.version, '0.0.0-unknown');

