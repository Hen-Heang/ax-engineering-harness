import { Ajv } from 'ajv';
import schema from '../../schemas/task-review.schema.json' with { type: 'json' };
import type { TaskReviewRecord } from '../../config/task-review.generated.js';
import type { TaskRecord } from '../../config/task.generated.js';
import type { ConfigIssue } from '../../config/validate.js';
import type { WorktreeSnapshot } from '../git/baseline.js';

/**
 * A person's review of one task: the baseline the changes are compared with, the
 * findings raised against them, which recorded quality gate stands as evidence for
 * each acceptance check, and the decision.
 *
 * Everything here is pure. The one rule that matters most is in `evaluateAcceptance`:
 * a check counts as verified only when a gate of a current recorded run passed for
 * it. A state a person typed is shown as theirs and never upgraded to verified, and
 * nothing an assistant said is consulted at all.
 */

const ajv = new Ajv({ allErrors: true, strict: true });
const check = ajv.compile<TaskReviewRecord>(schema);

export type TaskReviewValidation = { valid: true; record: TaskReviewRecord } | { valid: false; issues: ConfigIssue[] };
export type Finding = TaskReviewRecord['findings'][number];
export type FindingSeverity = Finding['severity'];
export type ReviewOutcome = NonNullable<TaskReviewRecord['decision']>['outcome'];

export const FINDING_SEVERITIES: readonly FindingSeverity[] = ['blocking', 'should-fix', 'note'];

function issues(errors: typeof check.errors): ConfigIssue[] {
  return (errors ?? []).map(error => ({ path: error.instancePath || '/', code: `schema.${error.keyword}`, message: error.message ?? 'Invalid review field.' }));
}

function refuse(path: string, code: string, message: string): TaskReviewValidation {
  return { valid: false, issues: [{ path, code, message }] };
}

export function validateTaskReview(input: unknown): TaskReviewValidation {
  if (!check(input)) return { valid: false, issues: issues(check.errors) };
  if (new Set(input.findings.map(finding => finding.id)).size !== input.findings.length) {
    return refuse('/findings', 'review.duplicate_finding', 'Finding identifiers must be unique.');
  }
  if (new Set(input.checkEvidence.map(link => link.checkId)).size !== input.checkEvidence.length) {
    return refuse('/checkEvidence', 'review.duplicate_link', 'A check has one evidence link at most.');
  }
  return { valid: true, record: input };
}

export function emptyTaskReview(taskId: string, now: Date): TaskReviewRecord {
  return { schemaVersion: 1, taskId, baseline: null, findings: [], checkEvidence: [], decision: null, updatedAt: now.toISOString() };
}

function touch(review: TaskReviewRecord, change: Partial<TaskReviewRecord>, now: Date): TaskReviewValidation {
  return validateTaskReview({ ...review, ...change, updatedAt: now.toISOString() });
}

/** Records the tree changes will be compared with. Replaces an earlier baseline. */
export function setBaseline(review: TaskReviewRecord, snapshot: WorktreeSnapshot, sessionId: string | null, now: Date): TaskReviewValidation {
  return touch(review, { baseline: { capturedAt: now.toISOString(), sessionId, snapshot: structuredClone(snapshot) } }, now);
}

export interface FindingInput {
  path?: unknown;
  line?: unknown;
  severity?: unknown;
  text?: unknown;
}

export function addFinding(review: TaskReviewRecord, input: FindingInput, now: Date): TaskReviewValidation {
  if (typeof input.text !== 'string' || input.text.trim() === '') return refuse('/text', 'review.empty', 'Describe the finding.');
  if (!FINDING_SEVERITIES.includes(input.severity as FindingSeverity)) return refuse('/severity', 'review.severity', 'Choose a severity.');
  const path = input.path === undefined || input.path === null || input.path === '' ? null : input.path;
  if (path !== null && typeof path !== 'string') return refuse('/path', 'review.path', 'The path is not valid.');
  const line = input.line === undefined || input.line === null || input.line === '' ? null : Number(input.line);
  if (line !== null && (!Number.isInteger(line) || line < 1)) return refuse('/line', 'review.line', 'A line is a whole number from 1.');
  if (line !== null && path === null) return refuse('/line', 'review.line', 'A line needs a file.');
  let n = review.findings.length + 1;
  const taken = new Set(review.findings.map(finding => finding.id));
  while (taken.has(`finding-${n}`)) n += 1;
  const finding: Finding = {
    id: `finding-${n}`,
    path,
    line,
    severity: input.severity as FindingSeverity,
    text: input.text.replace(/\r\n/g, '\n').trim(),
    status: 'open',
    createdAt: now.toISOString(),
    resolvedAt: null,
  };
  return touch(review, { findings: [...review.findings, finding] }, now);
}

export function setFindingStatus(review: TaskReviewRecord, id: string, status: Finding['status'], now: Date): TaskReviewValidation {
  const found = review.findings.find(finding => finding.id === id);
  if (!found) return refuse('/findings', 'review.unknown_finding', 'No such finding.');
  return touch(review, {
    findings: review.findings.map(finding => finding.id === id
      ? { ...finding, status, resolvedAt: status === 'resolved' ? now.toISOString() : null }
      : finding),
  }, now);
}

/** Links a check to a gate, or removes its link with `stage: null`. */
export function linkCheckEvidence(review: TaskReviewRecord, task: TaskRecord, checkId: string, stage: string | null, now: Date): TaskReviewValidation {
  if (!task.acceptanceChecks.some(item => item.id === checkId)) return refuse('/checkEvidence', 'review.unknown_check', 'No such acceptance check.');
  const others = review.checkEvidence.filter(link => link.checkId !== checkId);
  return touch(review, { checkEvidence: stage === null ? others : [...others, { checkId, stage }] }, now);
}

/** The parts of a recorded run that acceptance looks at. */
export interface EvidenceRun {
  id: string;
  gates: ReadonlyArray<{ stage: string; outcome: string }>;
  /** Whether the run checked the tree as it is now (same clean commit or same fingerprint). */
  current: boolean;
}

export type CheckSource = 'evidence' | 'recorded';
export type CheckVerdict = 'passed' | 'failed' | 'unavailable' | 'unrun' | 'stale';

export interface CheckAcceptance {
  checkId: string;
  text: string;
  source: CheckSource;
  /** Present when the check is linked to a gate. */
  stage: string | null;
  verdict: CheckVerdict;
}

export interface AcceptanceEvaluation {
  checks: CheckAcceptance[];
  /** Reasons the task cannot be accepted now. Empty means it can. */
  blockers: string[];
  /** Every check passed through a current recorded run. */
  verifiedByEvidence: boolean;
  openBlockingFindings: number;
}

function gateVerdict(outcome: string | undefined): CheckVerdict {
  if (outcome === 'passed') return 'passed';
  if (outcome === 'failed' || outcome === 'timed-out' || outcome === 'execution-error') return 'failed';
  if (outcome === 'unavailable') return 'unavailable';
  return 'unrun';
}

/**
 * Whether a task may be accepted, and on what grounds.
 *
 * A linked check takes its verdict from the gate's outcome in the attached run, and
 * only while that run is current; an old run makes it `stale`, never a pass. An
 * unlinked check keeps the state a person recorded, labelled as theirs. Acceptance is
 * refused while any check has not passed, while a linked check lacks current evidence,
 * or while a blocking finding is open.
 */
export function evaluateAcceptance(task: TaskRecord, review: TaskReviewRecord, run: EvidenceRun | null): AcceptanceEvaluation {
  const links = new Map(review.checkEvidence.map(link => [link.checkId, link.stage]));
  const checks: CheckAcceptance[] = task.acceptanceChecks.map(item => {
    const stage = links.get(item.id) ?? null;
    if (stage === null) return { checkId: item.id, text: item.text, source: 'recorded', stage, verdict: item.state };
    if (!run) return { checkId: item.id, text: item.text, source: 'evidence', stage, verdict: 'unrun' };
    if (!run.current) return { checkId: item.id, text: item.text, source: 'evidence', stage, verdict: 'stale' };
    return { checkId: item.id, text: item.text, source: 'evidence', stage, verdict: gateVerdict(run.gates.find(gate => gate.stage === stage)?.outcome) };
  });

  const blockers: string[] = [];
  if (checks.length === 0) blockers.push('Add at least one acceptance check.');
  const notPassed = checks.filter(item => item.verdict !== 'passed');
  if (notPassed.length) blockers.push(`${notPassed.length} acceptance check${notPassed.length === 1 ? ' has' : 's have'} not passed.`);
  if (checks.some(item => item.verdict === 'stale')) blockers.push('The attached run does not match the current working tree. Run the gates again.');
  const openBlockingFindings = review.findings.filter(finding => finding.status === 'open' && finding.severity === 'blocking').length;
  if (openBlockingFindings) blockers.push(`${openBlockingFindings} blocking finding${openBlockingFindings === 1 ? ' is' : 's are'} open.`);

  return {
    checks,
    blockers,
    verifiedByEvidence: checks.length > 0 && checks.every(item => item.source === 'evidence' && item.verdict === 'passed'),
    openBlockingFindings,
  };
}

export interface DecisionInput {
  outcome: unknown;
  note?: unknown;
}

/**
 * Records a review decision. Accepting is refused while `evaluateAcceptance` reports
 * a blocker; requesting changes is always possible and needs a note saying what.
 */
export function recordDecision(
  review: TaskReviewRecord,
  input: DecisionInput,
  acceptance: AcceptanceEvaluation,
  evidence: { runId: string | null; fingerprint: string | null },
  now: Date,
): TaskReviewValidation {
  if (input.outcome !== 'accepted' && input.outcome !== 'changes-requested') return refuse('/decision', 'review.outcome', 'Choose accept or request changes.');
  const note = typeof input.note === 'string' && input.note.trim() !== '' ? input.note.replace(/\r\n/g, '\n').trim() : null;
  if (input.outcome === 'accepted' && acceptance.blockers.length) {
    return refuse('/decision', 'review.not_acceptable', acceptance.blockers.join(' '));
  }
  if (input.outcome === 'changes-requested' && note === null) {
    return refuse('/decision', 'review.note_required', 'Say what needs to change.');
  }
  return touch(review, {
    decision: {
      outcome: input.outcome,
      decidedAt: now.toISOString(),
      note,
      runId: evidence.runId,
      fingerprint: evidence.fingerprint,
      verifiedByEvidence: input.outcome === 'accepted' && acceptance.verifiedByEvidence,
    },
  }, now);
}
