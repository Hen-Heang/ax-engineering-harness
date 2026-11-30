import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

/**
 * Where workbench records live: outside every repository, so task text written at
 * work is never one `git add .` away from a commit.
 *
 * `AX_WORKBENCH_HOME` wins when it is an absolute path, which is also how a person
 * keeps separate personal and work record sets. Otherwise the platform's per-user
 * application data directory is used.
 */
export function workbenchHome(
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): string {
  const explicit = env['AX_WORKBENCH_HOME'];
  if (explicit && isAbsolute(explicit)) return explicit;
  if (platform === 'win32') return join(env['LOCALAPPDATA'] || join(home, 'AppData', 'Local'), 'ax-workbench');
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'ax-workbench');
  const xdg = env['XDG_DATA_HOME'];
  return join(xdg && isAbsolute(xdg) ? xdg : join(home, '.local', 'share'), 'ax-workbench');
}
