import { discoverInventory } from '@ax-harness/core';

export type StackEvidence =
  | { ok: true; found: { id: string; title: string; summary: string }[]; unknown: string[] }
  | { ok: false };

/**
 * Stack evidence from the harness's existing bounded inventory, which reads a fixed
 * set of manifest and configuration paths and never source code. Areas the inventory
 * could not establish are listed as unknown, not hidden and not guessed. If the root
 * has gone away since it was registered, that is said rather than hidden.
 */
export async function stackEvidence(root: string): Promise<StackEvidence> {
  try {
    const inventory = await discoverInventory(root);
    const found = inventory.areas
      .filter(area => area.status === 'found')
      .map(area => ({ id: area.id, title: area.title, summary: area.findings.map(finding => finding.summary).join('; ') || 'Found' }));
    const unknown = inventory.areas.filter(area => area.status !== 'found').map(area => area.title);
    return { ok: true, found, unknown };
  } catch {
    return { ok: false };
  }
}
