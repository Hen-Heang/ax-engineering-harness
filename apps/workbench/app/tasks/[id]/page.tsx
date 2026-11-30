import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isFailurePath, nextPhases, phaseTitle, workflow } from '@ax-harness/core';
import { Denied } from '@/components/denied';
import { TaskEditor } from '@/components/task-editor';
import { StatusBadge } from '@/components/task-summary';
import { pageAccess, store } from '@/lib/server/context';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const result = await store().getTask((await params).id);
  if (!result.ok) {
    if (result.error.code === 'not-found') notFound();
    return <Denied reason={result.error.message} />;
  }
  const task = result.value;
  const project = await store().getProject(task.projectId);
  const phaseOptions = [task.phase, ...nextPhases(task.phase)].map(id => ({
    id,
    title: phaseTitle(id),
    failurePath: isFailurePath(task.phase, id),
  }));
  const reached = workflow.states.findIndex(state => state.id === task.phase);

  return (
    <div className="grid grid-cols-1 gap-6">
      <div>
        {project ? (
          <Link href={`/projects/${project.id}`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">← {project.name}</Link>
        ) : (
          <span className="text-sm text-destructive">Project “{task.projectId}” is no longer registered.</span>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight">{task.title}</h1>
          <StatusBadge status={task.status} />
        </div>
        <p className="text-xs text-muted-foreground">
          Created {new Date(task.createdAt).toLocaleString()} · updated {new Date(task.updatedAt).toLocaleString()} · <span className="font-mono">{task.id}</span>
        </p>
      </div>

      <nav aria-label="Lifecycle" tabIndex={0} className="overflow-x-auto rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <ol className="flex min-w-max gap-1 text-xs">
          {workflow.states.map((state, index) => (
            <li
              key={state.id}
              aria-current={state.id === task.phase ? 'step' : undefined}
              className={cn(
                'rounded-md border px-2 py-1',
                state.id === task.phase ? 'border-primary bg-primary text-primary-foreground' : index < reached ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {state.title}
            </li>
          ))}
        </ol>
      </nav>

      <div className="max-w-3xl">
        <TaskEditor task={task} phaseOptions={phaseOptions} />
      </div>
    </div>
  );
}
