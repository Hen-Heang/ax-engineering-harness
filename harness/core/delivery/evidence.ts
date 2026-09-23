import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { loadRunRecord } from '../observability/storage.js';

/**
 * What the local run records say about one exact commit.
 *
 * A quality run verifies a working tree, and a delivery step ships a commit. The two
 * are the same thing only when the run recorded that commit *and* a clean tree, so
 * anything else — no record, a record for another commit, a record made over local
 * edits — is reported for what it is and never counted as verification.
 */

export type QualityEvidenceStatus =
  /** A run over a clean tree at this commit passed every gate. */
  | 'passed'
  | 'failed'
  /** A run at this commit left gates unrun or unavailable. */
  | 'incomplete'
  /** The run was made over uncommitted edits, so it verified no commit. */
  | 'dirty-tree'
  | 'not-recorded';

export interface QualityEvidence {
  status: QualityEvidenceStatus;
  runId: string | null;
  finishedAt: string | null;
  /** Per-gate outcomes from that run, for a report. */
  gates: { stage: string; outcome: string }[];
}

/** The most records looked at, newest first, so a long history costs a bounded amount. */
const MAX_RECORDS = 200;

export async function qualityEvidence(root: string, commit: string): Promise<QualityEvidence> {
  const none: QualityEvidence = { status: 'not-recorded', runId: null, finishedAt: null, gates: [] };
  const directory = join(root, '.ax', 'runs');
  let names: string[];
  try {
    names = (await readdir(directory)).filter(name => /^run-[0-9a-f-]{36}\.json$/.test(name));
  } catch {
    return none;
  }

  const dated: { name: string; time: number }[] = [];
  for (const name of names) {
    try {
      dated.push({ name, time: (await stat(join(directory, name))).mtimeMs });
    } catch {
      // Vanished between listing and reading.
    }
  }
  dated.sort((a, b) => b.time - a.time);

  let best: { record: Awaited<ReturnType<typeof loadRunRecord>>; finished: number } | null = null;
  for (const { name } of dated.slice(0, MAX_RECORDS)) {
    const loaded = await loadRunRecord(join(directory, name));
    if (!loaded.valid || loaded.record.kind !== 'recorded') continue;
    if (loaded.record.repository?.commit !== commit) continue;
    const finished = Date.parse(loaded.record.finishedAt ?? '');
    if (best === null || finished > best.finished) best = { record: loaded, finished };
  }
  if (best === null || !best.record.valid) return none;

  const record = best.record.record;
  const gates = record.gates.map(gate => ({ stage: gate.stage, outcome: gate.outcome }));
  const base = { runId: record.id, finishedAt: record.finishedAt ?? null, gates };
  if (record.repository?.clean !== true) return { status: 'dirty-tree', ...base };
  if (record.finalStatus === 'pass') return { status: 'passed', ...base };
  if (record.finalStatus === 'fail') return { status: 'failed', ...base };
  return { status: 'incomplete', ...base };
}
