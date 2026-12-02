import type { Metadata } from 'next';
import { TEMPLATE_VARIABLES } from '@ax-harness/core';
import { Denied } from '@/components/denied';
import { PromptEditor } from '@/components/prompt-editor';
import { PromptLibrary } from '@/components/prompt-library';
import { isActive } from '@/components/task-summary';
import { Unreadable } from '@/components/unreadable';
import { PageBody, PageHeader } from '@/components/page';
import { pageAccess, store } from '@/lib/server/context';
import { templateSummary } from '@/lib/server/workspace';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Prompt Library' };

/**
 * The prompt library: built-in templates generated from the harness skills, and the
 * person's own templates from the data home, searchable and previewable against an
 * open task. Built-ins are read-only; duplicating one starts a personal copy in the
 * editor.
 */
export default async function PromptsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const [{ templates, unreadable }, { projects }, { tasks }] = await Promise.all([
    store().listTemplates(),
    store().listProjects(),
    store().listTasks(),
  ]);
  const projectName = new Map(projects.map(project => [project.id, project.name]));
  const openTasks = tasks
    .filter(isActive)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 50)
    .map(task => ({ id: task.id, title: task.title, projectName: projectName.get(task.projectId) ?? task.projectId }));

  return (
    <>
      <PageHeader current="Prompt Library" />
      <PageBody className="grid max-w-5xl grid-cols-1 gap-8">
      <section aria-labelledby="prompts-heading" className="grid gap-4">
        <div>
          <h1 id="prompts-heading" className="text-xl font-semibold tracking-tight">Prompt Library</h1>
          <p className="text-sm text-muted-foreground">
            Templates fill their <code className="font-mono text-xs">{'{{variables}}'}</code> from a task when you start a session. Available variables: {TEMPLATE_VARIABLES.join(', ')}.
            Add a blank of your own with <code className="font-mono text-xs">{'{{input.name}}'}</code>, such as <code className="font-mono text-xs">{'{{input.file}}'}</code>: you fill it in each time you use the template.
          </p>
        </div>
        <Unreadable records={unreadable} />
        <PromptLibrary
          templates={templates.map(template => ({ ...templateSummary(template), source: template.source }))}
          tasks={openTasks}
        />
      </section>

      <section aria-labelledby="editor-heading" className="grid gap-3">
        <h2 id="editor-heading" className="text-lg font-semibold tracking-tight">Write or replace a template</h2>
        <PromptEditor templates={templates.map(({ id, title, source, builtIn }) => ({ id, title, source, builtIn }))} />
      </section>
      </PageBody>
    </>
  );
}
