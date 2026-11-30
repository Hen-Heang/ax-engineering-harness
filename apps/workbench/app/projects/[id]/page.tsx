import Link from 'next/link';
import { notFound } from 'next/navigation';
import { discoverInventory, phaseTitle } from '@ax-harness/core';
import { Denied } from '@/components/denied';
import { NewTaskForm } from '@/components/new-task-form';
import { checkTally, StatusBadge } from '@/components/task-summary';
import { Unreadable } from '@/components/unreadable';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { pageAccess, store } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

/**
 * Stack evidence comes from the harness's existing bounded inventory, which reads a
 * fixed set of manifest and configuration paths and never source code. If the root
 * has gone away since it was registered, that is said rather than hidden.
 */
async function evidence(root: string) {
  try {
    const inventory = await discoverInventory(root);
    return { ok: true as const, areas: inventory.areas };
  } catch {
    return { ok: false as const };
  }
}

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const project = await store().getProject((await params).id);
  if (!project) notFound();
  const [{ tasks, unreadable }, inventory] = await Promise.all([store().listTasks(project.id), evidence(project.root)]);

  return (
    <div className="grid grid-cols-1 gap-6">
      <div>
        <Link href="/" className="text-sm text-muted-foreground underline-offset-4 hover:underline">← Projects</Link>
        <h1 className="mt-1 text-xl font-semibold tracking-tight">{project.name}</h1>
        <p className="break-all font-mono text-xs text-muted-foreground">{project.root}</p>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="tasks-heading" className="grid grid-cols-1 content-start gap-3">
          <h2 id="tasks-heading" className="text-base font-semibold">Tasks</h2>
          <Unreadable records={unreadable} />
          {tasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tasks for this project yet.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-2">
              {tasks.map(task => (
                <li key={task.id}>
                  <Link href={`/tasks/${task.id}`} className="block rounded-lg border px-3 py-2 outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium">{task.title}</span>
                      <StatusBadge status={task.status} />
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {phaseTitle(task.phase)} · {checkTally(task)} · updated {new Date(task.updatedAt).toLocaleString()}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <section aria-labelledby="evidence-heading" className="mt-4 grid gap-2">
            <h2 id="evidence-heading" className="text-base font-semibold">Stack evidence</h2>
            {!inventory.ok ? (
              <p className="text-sm text-destructive">The registered directory could not be inspected. It may have moved or been deleted.</p>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">From the harness inventory: known manifests and configuration only, no source code.</p>
                <dl className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
                  {inventory.areas.map(area => (
                    <div key={area.id} className="contents">
                      <dt className="font-medium">{area.title}</dt>
                      <dd className="text-muted-foreground">
                        {area.status === 'found' ? area.findings.map(finding => finding.summary).join('; ') || 'Found' : 'Unknown'}
                      </dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
          </section>
        </section>

        <Card>
          <CardHeader><CardTitle>New task</CardTitle></CardHeader>
          <CardContent><NewTaskForm projectId={project.id} /></CardContent>
        </Card>
      </div>
    </div>
  );
}
