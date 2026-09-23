import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { authorize, type Actor } from '../permissions/authorize.js';
import { readRepositoryState, type DefaultBranch } from '../git/state.js';
import { ENVIRONMENT_CAPABILITY, type DeploymentAdapter, type DeploymentEnvironment } from './deploy.js';
import type { GitClient } from '../git/client.js';
import type { AuthenticationState, CodeHost } from './hosts.js';
import type { ProjectConfig } from '../../config/project.generated.js';

/**
 * Whether each delivery workflow could run here, established without running one.
 *
 * Only read-only git queries are started, and the code host is asked whether
 * authentication is usable — never for the credential, and never with its output
 * shown. Deployment configuration is noticed by fixed file names at the root; its
 * presence is evidence that someone set a provider up, not that it works.
 */

export type ReadinessState = 'READY' | 'BLOCKED' | 'UNAVAILABLE' | 'REQUIRES APPROVAL' | 'DENIED' | 'NOT DECLARED';

export interface ReadinessRow {
  workflow: string;
  state: ReadinessState;
  detail: string;
}

export interface DeliveryReadiness {
  git: {
    repository: 'present' | 'absent' | 'git-unavailable';
    matchesProjectRoot: boolean;
    branch: string | null;
    remote: string | null;
    remoteExists: boolean;
    slug: string | null;
    defaultBranch: DefaultBranch | null;
  };
  github: {
    enabled: boolean;
    authentication: AuthenticationState | 'not-checked';
  };
  deployment: {
    evidence: string[];
    targets: { id: string; environment: DeploymentEnvironment; provider: string; adapter: boolean }[];
  };
  rows: ReadinessRow[];
}

/** Provider configuration looked up by exact name at the root. Presence only; nothing is read. */
export const DEPLOYMENT_EVIDENCE = [
  'vercel.json', '.vercel', '.github/workflows', 'railway.json', 'railway.toml', 'fly.toml',
  'render.yaml', 'netlify.toml', 'Dockerfile', 'docker-compose.yml', 'compose.yaml', 'k8s', 'helm', 'terraform',
] as const;

async function present(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export interface InspectDeliveryOptions {
  root: string;
  project: ProjectConfig;
  actor: Actor;
  git: GitClient;
  host?: CodeHost;
  adapters: readonly DeploymentAdapter[];
}

export async function inspectDelivery(options: InspectDeliveryOptions): Promise<DeliveryReadiness> {
  const { project, actor } = options;
  const remoteName = project.delivery?.git?.remote ?? 'origin';
  const read = await readRepositoryState(options.git, {
    remote: remoteName,
    ...(project.delivery?.git?.default_branch ? { declaredDefault: project.delivery.git.default_branch } : {}),
  });
  const repo = read.kind === 'repository' ? read : null;

  const githubEnabled = project.tools.github.enabled;
  const authentication = githubEnabled && options.host ? await options.host.authentication() : 'not-checked';

  const evidence: string[] = [];
  for (const name of DEPLOYMENT_EVIDENCE) {
    if (await present(join(options.root, ...name.split('/')))) evidence.push(name);
  }
  const targets = (project.delivery?.deployment?.targets ?? []).map(target => ({
    id: target.id,
    environment: target.environment,
    provider: target.provider,
    adapter: options.adapters.some(adapter => adapter.provider === target.provider),
  }));

  const allowed = (capability: string) => authorize({ actor, capability, project }).outcome;
  const rows: ReadinessRow[] = [];

  // Git branch workflow.
  if (!repo) {
    rows.push({ workflow: 'Git branch workflow', state: 'UNAVAILABLE', detail: read.kind === 'git-unavailable' ? 'git is not installed' : 'not a git repository' });
  } else if (!repo.matchesProjectRoot) {
    rows.push({ workflow: 'Git branch workflow', state: 'BLOCKED', detail: 'the project is not the repository top level' });
  } else if (repo.defaultBranch.status !== 'known') {
    rows.push({ workflow: 'Git branch workflow', state: 'BLOCKED', detail: `default branch ${repo.defaultBranch.status}; declare delivery.git.default_branch or pass --default-branch` });
  } else if (['create_branch', 'commit_worktree', 'push_working_branch'].some(id => allowed(id) !== 'allowed')) {
    rows.push({ workflow: 'Git branch workflow', state: 'BLOCKED', detail: 'a Git capability is not allowed; see ax policy' });
  } else if (!repo.remote?.exists) {
    rows.push({ workflow: 'Git branch workflow', state: 'READY', detail: `branch and commit only; remote ${remoteName} does not exist` });
  } else {
    rows.push({ workflow: 'Git branch workflow', state: 'READY', detail: `branch, commit, and push to ${remoteName}` });
  }

  // Pull requests and CI both need a GitHub remote, the tool switched on, and authentication.
  const hostGap = !githubEnabled ? 'tools.github is disabled'
    : !repo?.remote?.slug ? 'the remote is not a github.com repository'
      : authentication !== 'available' ? `GitHub authentication ${authentication === 'tool-missing' ? 'unavailable (gh not installed)' : 'unavailable'}`
        : null;
  rows.push(hostGap
    ? { workflow: 'PR workflow', state: 'UNAVAILABLE', detail: hostGap }
    : { workflow: 'PR workflow', state: 'READY', detail: 'every pull request needs an approval bound to it' });
  rows.push(hostGap
    ? { workflow: 'CI inspection', state: 'UNAVAILABLE', detail: hostGap }
    : { workflow: 'CI inspection', state: allowed('read_ci') === 'allowed' ? 'READY' : 'BLOCKED', detail: 'read-only' });

  const environmentRow = (label: string, environments: DeploymentEnvironment[]) => {
    const matching = targets.filter(target => environments.includes(target.environment));
    if (matching.length === 0) return { workflow: label, state: 'NOT DECLARED' as const, detail: 'no target declared' };
    const usable = matching.filter(target => target.adapter);
    if (usable.length === 0) {
      return { workflow: label, state: 'UNAVAILABLE' as const, detail: `no adapter for ${[...new Set(matching.map(t => t.provider))].join(', ')}` };
    }
    const decision = allowed(ENVIRONMENT_CAPABILITY[environments[0] ?? 'preview']);
    const state: ReadinessState = decision === 'allowed' ? 'READY' : decision === 'requires-approval' ? 'REQUIRES APPROVAL' : 'DENIED';
    return { workflow: label, state, detail: usable.map(target => target.id).join(', ') };
  };
  rows.push(environmentRow('preview deploy', ['preview', 'development']));
  rows.push(environmentRow('staging deploy', ['staging']));
  rows.push({ workflow: 'production deploy', state: 'DENIED', detail: 'denied by AX v0.x policy' });

  return {
    git: {
      repository: repo ? 'present' : read.kind === 'git-unavailable' ? 'git-unavailable' : 'absent',
      matchesProjectRoot: repo?.matchesProjectRoot ?? false,
      branch: repo?.branch ?? null,
      remote: repo?.remote?.exists ? remoteName : null,
      remoteExists: repo?.remote?.exists ?? false,
      slug: repo?.remote?.slug ?? null,
      defaultBranch: repo?.defaultBranch ?? null,
    },
    github: { enabled: githubEnabled, authentication },
    deployment: { evidence, targets },
    rows,
  };
}
