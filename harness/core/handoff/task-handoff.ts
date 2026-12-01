import type { HandoffRecord } from '../../config/handoff.generated.js';
import type { SessionRecord } from '../../config/session.generated.js';
import type { TaskRecord } from '../../config/task.generated.js';
import type { TaskReviewRecord } from '../../config/task-review.generated.js';
import type { AcceptanceEvaluation } from '../tasks/review.js';
import { validateHandoffRecord } from './check.js';

/**
 * Builds a task's handoff from what was recorded, keeping its sources apart.
 *
 * The handoff contract is the existing one, so another session or tool can resume
 * from it. Inside it, three kinds of statement are kept distinguishable by their
 * wording: what the repository shows (changed files), what a recorded run or a
 * person's review established (validation, decisions), and what an assistant claimed
 * (prefixed "Assistant claimed:"). An assistant's claim is never promoted to a fact.
 */

const NOTE = 320;
const LIST = 64;

function note(text: string): string {
  const flat = text.replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > NOTE ? `${flat.slice(0, NOTE - 1)}…` : flat;
}

function list(items: readonly string[]): string[] {
  const out = items.map(note).filter(Boolean);
  if (out.length <= LIST) return out;
  return [...out.slice(0, LIST - 1), `…and ${out.length - (LIST - 1)} more`];
}

const claimed = (items: readonly string[] | undefined) => (items ?? []).map(item => `Assistant claimed: ${item}`);

export interface TaskHandoffRun {
  id: string;
  finalStatus: string;
  finishedAt: string;
  current: boolean;
}

export interface TaskHandoffInput {
  task: TaskRecord;
  review: TaskReviewRecord;
  acceptance: AcceptanceEvaluation;
  /** The task's sessions, any order. The newest result is the one summarised. */
  sessions: readonly SessionRecord[];
  /** Paths the repository shows as changed, already filtered for secrets. */
  changedFiles: readonly string[];
  /** Whether `changedFiles` is relative to a baseline, and when it was taken. */
  baselineAt: string | null;
  run: TaskHandoffRun | null;
}

export type TaskHandoff =
  | { valid: true; record: HandoffRecord; markdown: string }
  | { valid: false; issues: { path: string; message: string }[] };

function verdictLine(item: AcceptanceEvaluation['checks'][number], run: TaskHandoffRun | null): string {
  if (item.source === 'evidence') {
    const where = run ? `gate ${item.stage} in ${run.id}` : `gate ${item.stage}`;
    if (item.verdict === 'stale') return `${item.text} — not verified: ${where} ran against a different working tree`;
    if (item.verdict === 'unrun') return `${item.text} — not verified: no recorded outcome for ${where}`;
    return `${item.text} — ${item.verdict} (${where})`;
  }
  return item.verdict === 'unrun'
    ? `${item.text} — not run`
    : `${item.text} — ${item.verdict}, recorded by a person without run evidence`;
}

export function buildTaskHandoff(input: TaskHandoffInput, idSuffix: string): TaskHandoff {
  const { task, review, acceptance, run } = input;
  const latest = [...input.sessions]
    .filter(session => session.result !== null)
    .sort((a, b) => (a.result!.producedAt < b.result!.producedAt ? 1 : -1))[0]?.result ?? null;
  const decision = review.decision;
  const openFindings = review.findings.filter(finding => finding.status === 'open');

  const status: HandoffRecord['status'] = task.status === 'abandoned' ? 'abandoned'
    : task.status === 'blocked' ? 'blocked'
      : decision?.outcome === 'accepted' ? 'complete' : 'partial';

  const completed = [
    ...(decision?.outcome === 'accepted'
      ? [`Review accepted on ${decision.decidedAt}${decision.verifiedByEvidence ? ', every check verified by a recorded run' : ', with checks resting on a person\'s record'}`]
      : []),
    ...claimed(latest?.completed),
  ];

  const decisions = [
    ...(decision ? [`Review ${decision.outcome} on ${decision.decidedAt}${decision.note ? `: ${decision.note}` : ''}`] : []),
    ...claimed(latest?.decisions),
  ];

  const blockers = [
    ...(decision?.outcome === 'accepted' ? [] : acceptance.blockers),
    ...openFindings.filter(finding => finding.severity === 'blocking')
      .map(finding => `Blocking finding${finding.path ? ` in ${finding.path}${finding.line ? `:${finding.line}` : ''}` : ''}: ${finding.text}`),
    ...claimed(latest?.blockers),
  ];

  const nextSteps = [
    ...openFindings.filter(finding => finding.severity !== 'blocking')
      .map(finding => `Address ${finding.severity} finding${finding.path ? ` in ${finding.path}` : ''}: ${finding.text}`),
    ...(decision?.outcome === 'changes-requested' && decision.note ? [`Make the requested changes: ${decision.note}`] : []),
    ...claimed(latest?.nextSteps),
  ];

  const validation = [
    run
      ? `Quality run ${run.id} finished ${run.finishedAt} with ${run.finalStatus}; ${run.current ? 'it matches the current working tree' : 'it does NOT match the current working tree'}`
      : 'No quality run is attached to this task.',
    ...acceptance.checks.map(item => `Check: ${verdictLine(item, run)}`),
    ...claimed(latest?.validation).map(line => `${line} (not verified)`),
  ];

  const changedFiles = [
    ...(input.baselineAt ? [] : ['No baseline was recorded; these are all uncommitted changes in the repository, not only this task\'s.']),
    ...input.changedFiles,
  ];

  const record: HandoffRecord = {
    schemaVersion: 1,
    id: `handoff-${task.id.replace(/^task-/, '')}-${idSuffix}`.slice(0, 64),
    goal: note(task.title).slice(0, 512),
    status,
    completed: list(completed),
    changedFiles: list(changedFiles),
    decisions: list(decisions),
    blockers: list(blockers),
    failedAttempts: list(claimed(latest?.failedAttempts)),
    nextSteps: list(nextSteps),
    validation: list(validation),
  };
  const checked = validateHandoffRecord(record);
  if (!checked.valid) return { valid: false, issues: checked.issues.map(issue => ({ path: issue.path, message: issue.message })) };
  return { valid: true, record: checked.record, markdown: renderHandoffMarkdown(checked.record, task, input.baselineAt) };
}

function section(title: string, items: readonly string[], empty: string): string {
  return `## ${title}\n\n${items.length ? items.map(item => `- ${item}`).join('\n') : `- ${empty}`}\n`;
}

export function renderHandoffMarkdown(record: HandoffRecord, task: TaskRecord, baselineAt: string | null): string {
  return [
    `# Handoff: ${record.goal}`,
    '',
    `Goal: ${record.goal}`,
    '',
    `Status: ${record.status}`,
    '',
    `- Task: ${task.id} · phase ${task.phase} · status ${task.status}`,
    `- Changed files compared with: ${baselineAt ? `baseline of ${baselineAt}` : 'HEAD (no baseline recorded)'}`,
    '- Lines starting "Assistant claimed:" are an assistant\'s own summary and were not verified.',
    '',
    section('Completed', record.completed, 'Nothing recorded as completed.'),
    section('Changed files', record.changedFiles, 'No changed files.'),
    section('Decisions', record.decisions, 'No decisions recorded.'),
    section('Blockers', record.blockers, 'None recorded.'),
    section('Failed attempts', record.failedAttempts, 'None recorded.'),
    section('Validation', record.validation, 'Nothing validated.'),
    section('Next steps', record.nextSteps, 'None recorded.'),
  ].join('\n');
}
