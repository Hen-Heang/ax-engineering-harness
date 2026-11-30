import Link from 'next/link';
import type { Metadata } from 'next';
import { phaseTitle } from '@ax-harness/core';
import { Denied } from '@/components/denied';
import { EmptyState, PageBody, PageHeader, PageTitle } from '@/components/page';
import { Unreadable } from '@/components/unreadable';
import { formatWhen } from '@/lib/format';
import { pageAccess, sessions, store } from '@/lib/server/context';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'AI Sessions' };

const STATUS = { running: 'Running', idle: 'Ready', failed: 'Last turn failed', cancelled: 'Stopped' } as const;

/** Every AI session, newest first, each linking back into its task's workspace. */
export default async function SessionsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const [{ sessions: all, unreadable }, { tasks }] = await Promise.all([store().listSessions(), store().listTasks()]);
  const running = sessions().running();
  const titles = new Map(tasks.map(task => [task.id, task.title]));

  return (
    <>
      <PageHeader current="AI Sessions" />
      <PageBody className="grid max-w-5xl grid-cols-1 gap-6">
        <PageTitle description={`Every conversation with an assistant, across tasks. ${running ? 'One is running now.' : 'Nothing is running.'}`}>AI Sessions</PageTitle>
        <Unreadable records={unreadable} />
        {all.length === 0 ? (
          <EmptyState title="No sessions yet">
            <p>Open a task and start one.</p>
          </EmptyState>
        ) : (
          <ul className="grid grid-cols-1 gap-2">
            {all.map(session => (
              <li key={session.id}>
                <Link
                  href={`/tasks/${session.taskId}?session=${session.id}`}
                  className="grid grid-cols-1 gap-0.5 rounded-lg border px-3 py-2.5 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3">
                    <span className="min-w-0 font-medium break-words">{titles.get(session.taskId) ?? `Task ${session.taskId} (no longer readable)`}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{formatWhen(session.updatedAt)}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {session.provider === 'manual' ? 'Manual' : 'Claude Code'} · {phaseTitle(session.phase)} · {session.template?.id ?? 'no template'} · {session.turns.length} {session.turns.length === 1 ? 'turn' : 'turns'} · {STATUS[session.status]}{session.result ? ' · has a result (unverified)' : ''}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PageBody>
    </>
  );
}
