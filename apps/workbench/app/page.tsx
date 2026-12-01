import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { getState, phaseTitle } from '@ax-harness/core';
import { Denied } from '@/components/denied';
import { EmptyState, PageBody, PageHeader, PageTitle, Section } from '@/components/page';
import { checkTally, isActive, RowList, StatusBadge, TaskRow } from '@/components/task-summary';
import { buttonVariants } from '@ax-harness/reference/components/ui/button';
import { Unreadable } from '@/components/unreadable';
import { shortPath } from '@/lib/format';
import { groupOf } from '@/lib/phase-groups';
import { QuickCapture } from '@/components/quick-capture';
import { pageAccess, store } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

const linkClass = 'inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Home answers "what was I doing?": the most recently touched open task first, then
 * the rest of the open work, then the registered projects.
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<{ project?: string | string[] }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const [{ projects, unreadable }, { tasks, unreadable: unreadableTasks }] = await Promise.all([
    store().listProjects(),
    store().listTasks(),
  ]);
  const projectName = new Map(projects.map(project => [project.id, project.name]));
  const active = tasks.filter(isActive).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const [current, ...others] = active;
  // The sidebar's "New task in …" links name the project to start in.
  const requested = (await searchParams).project;
  const chosenProject = typeof requested === 'string' && projects.some(project => project.id === requested) ? requested : null;
  const openCount = (projectId: string) => active.filter(task => task.projectId === projectId).length;

  return (
    <>
      <PageHeader current="Home" />
      <PageBody className="grid grid-cols-1 max-w-5xl gap-8">
        <PageTitle description="Pick up where you left off.">Home</PageTitle>
        <Unreadable records={[...unreadable, ...unreadableTasks]} />
        {projects.length > 0 ? (
          <Section title="Start a task" id="capture-heading">
            <QuickCapture projects={projects.map(({ id, name }) => ({ id, name }))} defaultProjectId={chosenProject ?? current?.projectId ?? null} key={chosenProject ?? 'default'} />
          </Section>
        ) : null}

        {projects.length === 0 ? (
          <EmptyState title="Register a repository to start">
            <p className="mb-3">Axweft records tasks against local repositories. It reads only known manifest files to describe a project, never source code.</p>
            <Link href="/projects" className={buttonVariants()}>Register a project</Link>
          </EmptyState>
        ) : (
          <>
            <Section title="Continue" id="continue-heading">
              {current ? (
                <div className="grid grid-cols-1 gap-3 rounded-lg border p-4">
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">{projectName.get(current.projectId) ?? current.projectId}</p>
                      <p className="text-base font-semibold break-words">{current.title}</p>
                    </div>
                    <StatusBadge status={current.status} />
                  </div>
                  <p className="text-sm">
                    <span className="font-medium">{groupOf(current.phase)?.title}</span>
                    <span className="text-muted-foreground"> · {phaseTitle(current.phase)} · {checkTally(current)}</span>
                  </p>
                  <p className="text-sm text-muted-foreground">{getState(current.phase)?.description}</p>
                  <div>
                    <Link href={`/tasks/${current.id}`} className={buttonVariants()}>
                      Open task <ArrowRight aria-hidden />
                    </Link>
                  </div>
                </div>
              ) : (
                <EmptyState title="No open tasks">
                  <p>Open a project to create one.</p>
                </EmptyState>
              )}
            </Section>

            {others.length > 0 ? (
              <Section
                title="Other open tasks"
                id="open-heading"
                actions={<Link href="/tasks" className={linkClass}>All tasks <ArrowRight className="size-3.5" aria-hidden /></Link>}
              >
                <RowList>
                  {others.slice(0, 8).map(task => (
                    <TaskRow key={task.id} task={task} phaseLabel={phaseTitle(task.phase)} projectName={projectName.get(task.projectId)} />
                  ))}
                </RowList>
              </Section>
            ) : null}

            <Section
              title="Projects"
              id="projects-heading"
              actions={<Link href="/projects" className={linkClass}>Manage <ArrowRight className="size-3.5" aria-hidden /></Link>}
            >
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {projects.map(project => (
                  <li key={project.id}>
                    <Link
                      href={`/projects/${project.id}`}
                      className="grid grid-cols-1 gap-0.5 rounded-lg border px-3 py-2.5 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate font-medium">{project.name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{openCount(project.id)} open</span>
                      </span>
                      <span className="truncate font-mono text-xs text-muted-foreground" title={project.root}>{shortPath(project.root)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          </>
        )}
      </PageBody>
    </>
  );
}
