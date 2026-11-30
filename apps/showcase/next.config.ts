import type { NextConfig } from 'next';
import { fileURLToPath } from 'node:url';

/**
 * The public showcase. `output: 'export'` makes the build plain files in `out/`:
 * no server runs, so there are no API routes, server actions, cookies or request-time
 * data, and nothing that could read a record or a repository. It renders only the
 * allowlisted engineering reference and its own static text. Tests in `tests/` keep
 * it that way.
 */
const workspaceRoot = fileURLToPath(new URL('../../', import.meta.url));

const config: NextConfig = {
  output: 'export',
  trailingSlash: true,
  reactStrictMode: true,
  poweredByHeader: false,
  images: { unoptimized: true },
  // The shared reference package ships TypeScript source, compiled with this app.
  transpilePackages: ['@ax-harness/reference'],
  turbopack: { root: workspaceRoot },
};

export default config;
