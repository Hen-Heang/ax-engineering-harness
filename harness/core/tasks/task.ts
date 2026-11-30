import { Ajv } from 'ajv';
import taskSchema from '../../schemas/task.schema.json' with { type: 'json' };
import projectSchema from '../../schemas/workbench-project.schema.json' with { type: 'json' };
import type { AcceptanceCheck, TaskRecord } from '../../config/task.generated.js';
import type { WorkbenchProject } from '../../config/workbench-project.generated.js';
import type { ConfigIssue } from '../../config/validate.js';
import { canTransition, getState, workflow, workflowStateIds } from '../workflow/lifecycle.js';

/**
 * Task records for a local workbench.
 *
 * Everything here is pure: validation and state changes over plain values. Where a
 * record is stored, and how a project root is checked against a real filesystem,
 * belong to the application that does the storing. Core only decides what a valid
 * task is and which changes to one are permitted.
 *
 * A task's phase is a state of the harness lifecycle, not a parallel vocabulary, and
 * it moves only along transitions that lifecycle permits. Nothing here advances a
 * phase on its own; a person does, and this module says whether the move is allowed.
 */

const ajv = new Ajv({ allErrors: true, strict: true });
const checkTask = ajv.compile<TaskRecord>(taskSchema);
const checkProject = ajv.compile<WorkbenchProject>(projectSchema);

export type TaskValidation = { valid: true; record: TaskRecord } | { valid: false; issues: ConfigIssue[] };
export type ProjectValidation = { valid: true; record: WorkbenchProject } | { valid: false; issues: ConfigIssue[] };

export const TASK_STATUSES = ['open', 'blocked', 'done', 'abandoned'] as const;
export const ACCEPTANCE_STATES = ['unrun', 'passed', 'failed', 'unavailable'] as const;
export const MAX_ACCEPTANCE_CHECKS = 32;

const IDENTIFIER = /^[a-z][a-z0-9_-]{0,63}$/;

function schemaIssues(errors: typeof checkTask.errors, fallback: string): ConfigIssue[] {
  return (errors ?? []).map(error => ({
    path: error.instancePath || '/',
    code: `schema.${error.keyword}`,
    message: error.message ?? fallback,
  }));
}

export function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && IDENTIFIER.test(value);
}

/** Validates a task against its schema and against the lifecycle its phase names. */
export function validateTaskRecord(input: unknown): TaskValidation {
  if (!checkTask(input)) return { valid: false, issues: schemaIssues(checkTask.errors, 'Invalid task field.') };
  const issues: ConfigIssue[] = [];
  if (!workflowStateIds.includes(input.phase)) {
    issues.push({ path: '/phase', code: 'task.unknown_phase', message: `"${input.phase}" is not a lifecycle state.` });
  }
  const ids = new Set(input.acceptanceChecks.map(check => check.id));
  if (ids.size !== input.acceptanceChecks.length) {
    issues.push({ path: '/acceptanceChecks', code: 'task.duplicate_check', message: 'Acceptance check identifiers must be unique.' });
  }
  if (input.updatedAt < input.createdAt) {
    issues.push({ path: '/updatedAt', code: 'task.time_order', message: 'A task cannot be updated before it was created.' });
  }
  return issues.length ? { valid: false, issues } : { valid: true, record: input };
}

export function validateWorkbenchProject(input: unknown): ProjectValidation {
  if (checkProject(input)) return { valid: true, record: input };
  return { valid: false, issues: schemaIssues(checkProject.errors, 'Invalid project field.') };
}

/** Phases a task in `phase` may move to: the lifecycle's next states and its failure path. */
export function nextPhases(phase: string): string[] {
  const state = getState(phase);
  if (!state) return [];
  const next: readonly string[] = state.next;
  return [...next, ...(state.onFailure ? [state.onFailure] : [])];
}

export function phaseTitle(phase: string): string {
  return getState(phase)?.title ?? phase;
}

export interface NewTaskInput {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  acceptanceChecks?: string[];
}

function timestamp(now: Date): string {
  return now.toISOString();
}

/** Builds a new task in the lifecycle's initial state, every check unrun. */
export function createTaskRecord(input: NewTaskInput, now: Date): TaskValidation {
  return validateTaskRecord({
    schemaVersion: 1,
    id: input.id,
    projectId: input.projectId,
    title: typeof input.title === 'string' ? input.title.trim() : input.title,
    description: input.description ?? '',
    phase: workflow.initial,
    status: 'open',
    acceptanceChecks: (input.acceptanceChecks ?? [])
      .map(text => (typeof text === 'string' ? text.trim() : text))
      .filter(text => text !== '')
      .map((text, index) => ({ id: `check-${index + 1}`, text, state: 'unrun' })),
    createdAt: timestamp(now),
    updatedAt: timestamp(now),
  });
}

export interface AcceptanceCheckInput {
  /** Omitted for a check being added. */
  id?: string;
  text: string;
  state?: AcceptanceCheck['state'];
}

export interface TaskUpdate {
  title?: string;
  description?: string;
  status?: TaskRecord['status'];
  phase?: string;
  /** The complete list after the change. Checks not listed are removed. */
  acceptanceChecks?: AcceptanceCheckInput[];
}

export type TaskUpdateResult =
  | { valid: true; record: TaskRecord }
  | { valid: false; issues: ConfigIssue[] };

function nextCheckId(taken: Set<string>): string {
  for (let n = 1; ; n += 1) {
    const id = `check-${n}`;
    if (!taken.has(id)) return id;
  }
}

/**
 * Applies a person's edit to a task. A phase change must be a transition the
 * lifecycle permits; staying in the same phase is always allowed. A new check
 * starts unrun unless a state is given explicitly. The identity, project and
 * creation time of a task never change.
 */
export function applyTaskUpdate(current: TaskRecord, update: TaskUpdate, now: Date): TaskUpdateResult {
  if (update.phase !== undefined && update.phase !== current.phase && !canTransition(current.phase, update.phase)) {
    return {
      valid: false,
      issues: [{
        path: '/phase',
        code: 'task.transition_not_allowed',
        message: `The lifecycle does not permit moving from "${current.phase}" to "${update.phase}".`,
      }],
    };
  }

  let acceptanceChecks = current.acceptanceChecks;
  if (update.acceptanceChecks !== undefined) {
    const existing = new Map(current.acceptanceChecks.map(check => [check.id, check]));
    const taken = new Set<string>();
    const unknown = update.acceptanceChecks.find(check => check.id !== undefined && !existing.has(check.id));
    if (unknown) {
      return {
        valid: false,
        issues: [{ path: '/acceptanceChecks', code: 'task.unknown_check', message: `No acceptance check "${unknown.id}" exists on this task.` }],
      };
    }
    for (const check of update.acceptanceChecks) if (check.id !== undefined) taken.add(check.id);
    acceptanceChecks = update.acceptanceChecks.map(check => {
      const id = check.id ?? nextCheckId(taken);
      taken.add(id);
      return {
        id,
        text: typeof check.text === 'string' ? check.text.trim() : check.text,
        state: check.state ?? existing.get(id)?.state ?? 'unrun',
      };
    });
  }

  const updatedAt = timestamp(now);
  return validateTaskRecord({
    ...current,
    title: update.title !== undefined ? (typeof update.title === 'string' ? update.title.trim() : update.title) : current.title,
    description: update.description ?? current.description,
    status: update.status ?? current.status,
    phase: update.phase ?? current.phase,
    acceptanceChecks,
    // A clock that moved backwards must not produce a record that fails validation.
    updatedAt: updatedAt < current.createdAt ? current.createdAt : updatedAt,
  });
}
