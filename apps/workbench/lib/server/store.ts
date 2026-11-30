import { randomBytes } from 'node:crypto';
import { mkdir, open, readdir, rename, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  applyTaskUpdate, createTaskRecord, isIdentifier, validateTaskRecord, validateWorkbenchProject,
} from '@ax-harness/core';
import type { TaskRecord, TaskUpdate, WorkbenchProject } from '@ax-harness/core';
import { checkProjectRoot, ROOT_REASONS, sameRoot } from './roots';

/**
 * Local JSON records for the workbench.
 *
 * Layout under the data home:
 *
 *   projects.json        { schemaVersion: 1, projects: WorkbenchProject[] }
 *   tasks/<task-id>.json TaskRecord
 *
 * A file name is only ever built from an identifier that has already matched the
 * schema's identifier pattern, so no request value reaches a path unchecked. Writes
 * go to a temporary sibling first and are renamed into place, so a crash leaves
 * either the old record or the new one, never half of one. Every record is validated
 * on the way in and on the way out; a file that no longer validates is reported, not
 * silently dropped or repaired.
 */

export const MAX_RECORD_BYTES = 256 * 1024;

export interface StoreError {
  code: 'invalid' | 'not-found' | 'conflict' | 'storage';
  message: string;
  issues?: { path: string; message: string }[];
}

export type StoreResult<T> = { ok: true; value: T } | { ok: false; error: StoreError };

export interface UnreadableRecord {
  file: string;
  reason: string;
}

interface ProjectsFile {
  schemaVersion: 1;
  projects: unknown[];
}

function slug(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return /^[a-z]/.test(base) ? base : `p-${base}`.replace(/-+$/, '');
}

export function newTaskId(): string {
  return `task-${randomBytes(5).toString('hex')}`;
}

export function newProjectId(name: string): string {
  return `${slug(name)}-${randomBytes(3).toString('hex')}`;
}

async function readBounded(file: string): Promise<{ ok: true; text: string } | { ok: false; code: string }> {
  let handle;
  try {
    handle = await open(file, 'r');
    const info = await handle.stat();
    if (!info.isFile()) return { ok: false, code: 'not-a-file' };
    if (info.size > MAX_RECORD_BYTES) return { ok: false, code: 'too-large' };
    const buffer = Buffer.alloc(info.size);
    await handle.read(buffer, 0, info.size, 0);
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(buffer) };
  } catch (error) {
    return { ok: false, code: (error as NodeJS.ErrnoException).code ?? 'unreadable' };
  } finally {
    await handle?.close();
  }
}

async function writeAtomic(file: string, value: unknown): Promise<void> {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  if (Buffer.byteLength(text) > MAX_RECORD_BYTES) throw new Error('Record exceeds the size limit.');
  const temporary = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  const handle = await open(temporary, 'wx');
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export class WorkbenchStore {
  readonly home: string;
  private readonly platform: NodeJS.Platform;
  private readonly now: () => Date;
  /** Serialises writes within this process so two edits cannot interleave. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(home: string, options: { platform?: NodeJS.Platform; now?: () => Date } = {}) {
    this.home = home;
    this.platform = options.platform ?? process.platform;
    this.now = options.now ?? (() => new Date());
  }

  private get projectsFile(): string {
    return join(this.home, 'projects.json');
  }

  private get tasksDirectory(): string {
    return join(this.home, 'tasks');
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async listProjects(): Promise<{ projects: WorkbenchProject[]; unreadable: UnreadableRecord[] }> {
    const read = await readBounded(this.projectsFile);
    if (!read.ok) {
      return read.code === 'ENOENT'
        ? { projects: [], unreadable: [] }
        : { projects: [], unreadable: [{ file: 'projects.json', reason: read.code }] };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(read.text);
    } catch {
      return { projects: [], unreadable: [{ file: 'projects.json', reason: 'malformed JSON' }] };
    }
    const file = parsed as Partial<ProjectsFile>;
    if (!file || file.schemaVersion !== 1 || !Array.isArray(file.projects)) {
      return { projects: [], unreadable: [{ file: 'projects.json', reason: 'unexpected structure' }] };
    }
    const projects: WorkbenchProject[] = [];
    const unreadable: UnreadableRecord[] = [];
    file.projects.forEach((entry, index) => {
      const result = validateWorkbenchProject(entry);
      if (result.valid) projects.push(result.record);
      else unreadable.push({ file: `projects.json #${index + 1}`, reason: result.issues.map(issue => issue.message).join('; ') });
    });
    return { projects, unreadable };
  }

  async getProject(id: string): Promise<WorkbenchProject | undefined> {
    if (!isIdentifier(id)) return undefined;
    return (await this.listProjects()).projects.find(project => project.id === id);
  }

  addProject(input: { name?: unknown; root?: unknown }): Promise<StoreResult<WorkbenchProject>> {
    return this.exclusive(async () => {
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      const root = await checkProjectRoot(input.root, this.home, this.platform);
      if (!root.ok) return { ok: false, error: { code: 'invalid', message: ROOT_REASONS[root.reason] } };

      const current = await this.listProjects();
      if (current.unreadable.length) {
        return { ok: false, error: { code: 'storage', message: 'projects.json has entries that do not validate; fix or remove them before adding another.' } };
      }
      const duplicate = current.projects.find(project => sameRoot(project.root, root.root, this.platform));
      if (duplicate) return { ok: false, error: { code: 'conflict', message: `That directory is already registered as “${duplicate.name}”.` } };

      const record = {
        schemaVersion: 1 as const,
        id: newProjectId(name || basename(root.root)),
        name: name || basename(root.root),
        root: root.root,
        addedAt: this.now().toISOString(),
      };
      const valid = validateWorkbenchProject(record);
      if (!valid.valid) {
        return { ok: false, error: { code: 'invalid', message: 'The project could not be recorded.', issues: valid.issues } };
      }
      try {
        await mkdir(this.home, { recursive: true });
        await writeAtomic(this.projectsFile, { schemaVersion: 1, projects: [...current.projects, valid.record] });
      } catch {
        return { ok: false, error: { code: 'storage', message: 'The project could not be saved.' } };
      }
      return { ok: true, value: valid.record };
    });
  }

  private taskFile(id: string): string {
    // Callers have checked `isIdentifier(id)`; the pattern admits no separator or dot.
    return join(this.tasksDirectory, `${id}.json`);
  }

  async getTask(id: string): Promise<StoreResult<TaskRecord>> {
    if (!isIdentifier(id)) return { ok: false, error: { code: 'not-found', message: 'No such task.' } };
    const read = await readBounded(this.taskFile(id));
    if (!read.ok) {
      return read.code === 'ENOENT'
        ? { ok: false, error: { code: 'not-found', message: 'No such task.' } }
        : { ok: false, error: { code: 'storage', message: `The task record could not be read (${read.code}).` } };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(read.text);
    } catch {
      return { ok: false, error: { code: 'storage', message: 'The task record is not valid JSON.' } };
    }
    const result = validateTaskRecord(parsed);
    if (!result.valid) return { ok: false, error: { code: 'storage', message: 'The task record does not validate.', issues: result.issues } };
    if (result.record.id !== id) return { ok: false, error: { code: 'storage', message: 'The task record names a different task.' } };
    return { ok: true, value: result.record };
  }

  async listTasks(projectId?: string): Promise<{ tasks: TaskRecord[]; unreadable: UnreadableRecord[] }> {
    let names: string[];
    try {
      names = await readdir(this.tasksDirectory);
    } catch {
      return { tasks: [], unreadable: [] };
    }
    const tasks: TaskRecord[] = [];
    const unreadable: UnreadableRecord[] = [];
    for (const name of names.sort()) {
      if (!name.endsWith('.json')) continue;
      const id = name.slice(0, -'.json'.length);
      if (!isIdentifier(id)) {
        unreadable.push({ file: name, reason: 'file name is not a task identifier' });
        continue;
      }
      const result = await this.getTask(id);
      if (!result.ok) {
        unreadable.push({ file: name, reason: result.error.message });
        continue;
      }
      if (projectId === undefined || result.value.projectId === projectId) tasks.push(result.value);
    }
    tasks.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { tasks, unreadable };
  }

  createTask(input: { projectId?: unknown; title?: unknown; description?: unknown; acceptanceChecks?: unknown }): Promise<StoreResult<TaskRecord>> {
    return this.exclusive(async () => {
      if (typeof input.projectId !== 'string' || !(await this.getProject(input.projectId))) {
        return { ok: false, error: { code: 'invalid', message: 'Choose a registered project.' } };
      }
      const checks = Array.isArray(input.acceptanceChecks) ? input.acceptanceChecks : [];
      if (!checks.every(check => typeof check === 'string')) {
        return { ok: false, error: { code: 'invalid', message: 'Acceptance checks must be text.' } };
      }
      const created = createTaskRecord({
        id: newTaskId(),
        projectId: input.projectId,
        title: typeof input.title === 'string' ? input.title : '',
        ...(typeof input.description === 'string' ? { description: input.description } : {}),
        acceptanceChecks: checks as string[],
      }, this.now());
      if (!created.valid) return { ok: false, error: { code: 'invalid', message: 'The task is not valid.', issues: created.issues } };
      try {
        await mkdir(this.tasksDirectory, { recursive: true });
        await writeAtomic(this.taskFile(created.record.id), created.record);
      } catch {
        return { ok: false, error: { code: 'storage', message: 'The task could not be saved.' } };
      }
      return { ok: true, value: created.record };
    });
  }

  updateTask(id: string, update: TaskUpdate): Promise<StoreResult<TaskRecord>> {
    return this.exclusive(async () => {
      const current = await this.getTask(id);
      if (!current.ok) return current;
      const next = applyTaskUpdate(current.value, update, this.now());
      if (!next.valid) return { ok: false, error: { code: 'invalid', message: next.issues[0]?.message ?? 'The change is not valid.', issues: next.issues } };
      try {
        await writeAtomic(this.taskFile(id), next.record);
      } catch {
        return { ok: false, error: { code: 'storage', message: 'The task could not be saved.' } };
      }
      return { ok: true, value: next.record };
    });
  }
}
