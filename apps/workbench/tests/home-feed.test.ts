import assert from 'node:assert/strict';
import test from 'node:test';
import type { SessionRecord, TaskRecord } from '@ax-harness/core';
import { homeFeed } from '../lib/home-feed';

const at = (minute: number) => `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z`;

function task(id: string, minute: number, extra: Partial<TaskRecord> = {}): TaskRecord {
  return {
    schemaVersion: 1, id, projectId: 'p', title: `Task ${id}`, description: '', phase: 'requirement', status: 'open',
    acceptanceChecks: [], createdAt: at(0), updatedAt: at(minute), ...extra,
  };
}

function session(id: string, taskId: string, minute: number, extra: Partial<SessionRecord> = {}): SessionRecord {
  return {
    schemaVersion: 1, id, taskId, projectId: 'p', provider: 'claude-code', phase: 'requirement', mode: 'read-only',
    template: { id: 'investigate', hash: 'h', edited: false }, providerSessionId: 'c', status: 'idle', turns: [], result: null,
    createdAt: at(minute), updatedAt: at(minute), ...extra,
  };
}

const projects = [{ id: 'p', name: 'Orders' }];

test('what waits for the person comes from statuses and phases only', () => {
  const feed = homeFeed(projects, [
    task('waiting', 1),
    task('failing', 2),
    task('recovered', 3),
    task('blocked', 4, { status: 'blocked' }),
    task('review', 5, { phase: 'human-approval' }),
    task('closed', 6, { status: 'done' }),
    task('quiet', 7),
  ], [
    session('s-wait', 'waiting', 10, { provider: 'manual', mode: 'manual', status: 'running' }),
    session('s-fail', 'failing', 11, { status: 'failed' }),
    // A failure followed by a newer session on the same task is history.
    session('s-old-fail', 'recovered', 8, { status: 'failed' }),
    session('s-new', 'recovered', 12),
    // A closed task's sessions never ask for attention.
    session('s-closed', 'closed', 13, { provider: 'manual', mode: 'manual', status: 'running' }),
    session('s-quiet', 'quiet', 14),
  ], new Map([['investigate', 'Investigate']]));

  assert.deepEqual(feed.attention.map(entry => [entry.kind, entry.taskId, entry.sessionId]), [
    ['turn-failed', 'failing', 's-fail'],
    ['awaiting-reply', 'waiting', 's-wait'],
    ['review', 'review', null],
    ['blocked', 'blocked', null],
  ]);
  assert.equal(feed.attention[1]!.note, 'Awaiting your pasted reply');
});

test('recent conversations are the newest sessions with their real status', () => {
  const feed = homeFeed(projects, [task('a', 1), task('b', 2)], [
    session('s1', 'a', 3),
    session('s2', 'b', 5, { status: 'running' }),
    session('s3', 'a', 4, { provider: 'manual', mode: 'manual', status: 'running', template: null }),
    session('orphan', 'gone', 9),
  ], new Map([['investigate', 'Investigate']]), { attention: 8, recent: 2 });
  assert.deepEqual(feed.recent.map(entry => [entry.sessionId, entry.note, entry.label, entry.projectName]), [
    ['s2', 'Running', 'Investigate', 'Orders'],
    ['s3', 'Awaiting reply', 'Manual session', 'Orders'],
  ]);
});
