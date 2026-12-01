import type { SessionRecord, TaskRecord } from '@ax-harness/core';
import { sessionStatusLabel } from '@/lib/workspace-tree';

/*
 * What Home lists besides the composer, derived from the records each time and never
 * stored: the things that wait for the person, and the most recent conversations.
 * Every entry comes from a record's own status or phase; nothing is guessed.
 */

export type AttentionKind = 'awaiting-reply' | 'turn-failed' | 'review' | 'blocked';

export interface FeedEntry {
  kind: AttentionKind | 'recent';
  /** What the entry says about the work, in a few words. */
  note: string;
  taskId: string;
  taskTitle: string;
  projectName: string;
  sessionId: string | null;
  /** The session's template title, when the entry is a session. */
  label: string | null;
  at: string;
}

export interface HomeFeed {
  attention: FeedEntry[];
  recent: FeedEntry[];
}

export const ATTENTION_NOTE: Record<AttentionKind, string> = {
  'awaiting-reply': 'Awaiting your pasted reply',
  'turn-failed': 'Last turn failed',
  review: 'Waiting for your review',
  blocked: 'Blocked',
};

const ACTIVE = new Set<TaskRecord['status']>(['open', 'blocked']);

export function homeFeed(
  projects: readonly { id: string; name: string }[],
  tasks: readonly TaskRecord[],
  sessions: readonly SessionRecord[],
  templateTitles: ReadonlyMap<string, string> = new Map(),
  limits = { attention: 8, recent: 6 },
): HomeFeed {
  const projectName = new Map(projects.map(project => [project.id, project.name]));
  const taskById = new Map(tasks.map(task => [task.id, task]));
  const newestFirst = [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const latestByTask = new Map<string, SessionRecord>();
  for (const session of newestFirst) if (!latestByTask.has(session.taskId)) latestByTask.set(session.taskId, session);

  const entry = (kind: FeedEntry['kind'], note: string, task: TaskRecord, session: SessionRecord | null, at: string): FeedEntry => ({
    kind,
    note,
    taskId: task.id,
    taskTitle: task.title,
    projectName: projectName.get(task.projectId) ?? task.projectId,
    sessionId: session?.id ?? null,
    label: session ? (session.template ? templateTitles.get(session.template.id) ?? session.template.id : session.provider === 'manual' ? 'Manual session' : 'Claude Code session') : null,
    at,
  });

  const attention: FeedEntry[] = [];
  for (const session of newestFirst) {
    const task = taskById.get(session.taskId);
    if (!task || !ACTIVE.has(task.status)) continue;
    if (session.provider === 'manual' && session.status === 'running') {
      attention.push(entry('awaiting-reply', ATTENTION_NOTE['awaiting-reply'], task, session, session.updatedAt));
    } else if (session.status === 'failed' && latestByTask.get(task.id) === session) {
      // Only the task's latest session: an older failure that was followed up is history.
      attention.push(entry('turn-failed', ATTENTION_NOTE['turn-failed'], task, session, session.updatedAt));
    }
  }
  for (const task of tasks) {
    if (task.status === 'blocked') attention.push(entry('blocked', ATTENTION_NOTE.blocked, task, null, task.updatedAt));
    else if (task.status === 'open' && task.phase === 'human-approval') attention.push(entry('review', ATTENTION_NOTE.review, task, null, task.updatedAt));
  }
  attention.sort((a, b) => b.at.localeCompare(a.at));

  const recent = newestFirst
    .filter(session => taskById.has(session.taskId))
    .slice(0, limits.recent)
    .map(session => entry('recent', sessionStatusLabel(session), taskById.get(session.taskId)!, session, session.updatedAt));

  return { attention: attention.slice(0, limits.attention), recent };
}
