import Link from 'next/link';
import { AddProjectForm } from '@/components/add-project-form';
import { Denied } from '@/components/denied';
import { Unreadable } from '@/components/unreadable';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { pageAccess, store } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

export default async function ProjectsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const [{ projects, unreadable }, { tasks, unreadable: unreadableTasks }] = await Promise.all([
    store().listProjects(),
    store().listTasks(),
  ]);
  const openCount = (projectId: string) => tasks.filter(task => task.projectId === projectId && task.status !== 'done' && task.status !== 'abandoned').length;

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <section aria-labelledby="projects-heading" className="grid grid-cols-1 content-start gap-3">
        <h1 id="projects-heading" className="text-xl font-semibold tracking-tight">Projects</h1>
        <Unreadable records={[...unreadable, ...unreadableTasks]} />
        {projects.length === 0 ? (
          <p className="text-sm text-muted-foreground">No projects yet. Add a local repository to start tracking tasks for it.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-2">
            {projects.map(project => (
              <li key={project.id}>
                <Link href={`/projects/${project.id}`} className="block rounded-lg border px-3 py-2 outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{project.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{openCount(project.id)} open</span>
                  </div>
                  <div className="truncate font-mono text-xs text-muted-foreground" title={project.root}>{project.root}</div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Card>
        <CardHeader><CardTitle>Add project</CardTitle></CardHeader>
        <CardContent><AddProjectForm /></CardContent>
      </Card>
    </div>
  );
}
