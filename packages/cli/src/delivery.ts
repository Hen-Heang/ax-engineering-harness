import {
  createDeliveryId, githubActionsDeployment, githubHost, gitClient, persistDeliveryRecord,
  type AuthorizationDecision, type CodeHost, type DeliveryRecord, type DeploymentAdapter, type GitClient,
} from '@ax-harness/core';
import type { Io } from './io.js';
import { CLI_ACTOR } from './commands/quality.js';

/**
 * What the delivery commands share: how the CLI composes core with its adapters,
 * how a decision is printed, and how an execution is recorded.
 *
 * Composition happens here and nowhere else. Core receives a git client, a code
 * host and a list of deployment adapters as arguments, so it never imports GitHub,
 * and this is the one file that decides GitHub is the host this CLI talks to.
 */

export interface DeliveryServices {
  git: GitClient;
  host: CodeHost;
  adapters: DeploymentAdapter[];
}

export function services(root: string): DeliveryServices {
  return {
    git: gitClient(root),
    host: githubHost({ cwd: root }),
    adapters: [githubActionsDeployment({ cwd: root })],
  };
}

export function decisionText(decision: AuthorizationDecision | null): string {
  if (decision === null) return 'not evaluated';
  if (decision.outcome === 'denied') return `DENIED (${decision.reason})`;
  if (decision.outcome === 'requires-approval') return 'REQUIRES APPROVAL';
  return 'ALLOWED';
}

export function short(sha: string | null | undefined): string {
  return sha ? sha.slice(0, 12) : 'unknown';
}

export function row(io: Io, label: string, value: string): void {
  io.out(`  ${label.padEnd(20)}${value}`);
}

export function section(io: Io, title: string): void {
  io.out('');
  io.out(title);
}

type RecordInput = Omit<DeliveryRecord, 'schemaVersion' | 'id' | 'kind' | 'actor'>;

/**
 * Persists a delivery record and says where, or says it was not saved.
 *
 * A record that fails validation is not written, and the command reports that
 * rather than pretending it kept evidence it did not.
 */
export async function recordDelivery(io: Io, root: string, input: RecordInput): Promise<boolean> {
  const saved = await persistDeliveryRecord(root, {
    schemaVersion: 1,
    id: createDeliveryId(),
    kind: 'delivery',
    actor: { kind: CLI_ACTOR.kind },
    ...input,
  });
  if (saved.saved) {
    io.out(`Recorded: ${saved.file}`);
    return true;
  }
  io.err(`Delivery record was not saved: ${saved.code}.`);
  return false;
}
