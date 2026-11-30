import type { Metadata } from 'next';
import { phaseTitle, TEMPLATE_VARIABLES } from '@ax-harness/core';
import { Denied } from '@/components/denied';
import { PromptEditor } from '@/components/prompt-editor';
import { Unreadable } from '@/components/unreadable';
import { Badge } from '@ax-harness/reference/components/ui/badge';
import { PageBody, PageHeader } from '@/components/page';
import { pageAccess, store } from '@/lib/server/context';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Prompt Library' };

/**
 * The prompt library: built-in templates generated from the harness skills, and the
 * person's own templates from the data home. Built-ins are read-only; duplicating one
 * starts a personal copy in the editor.
 */
export default async function PromptsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const { templates, unreadable } = await store().listTemplates();
  const phases = [...new Set(templates.map(template => template.phase))];

  return (
    <>
      <PageHeader current="Prompt Library" />
      <PageBody className="grid max-w-5xl grid-cols-1 gap-8">
      <section aria-labelledby="prompts-heading" className="grid gap-4">
        <div>
          <h1 id="prompts-heading" className="text-xl font-semibold tracking-tight">Prompt Library</h1>
          <p className="text-sm text-muted-foreground">
            Templates fill their <code className="font-mono text-xs">{'{{variables}}'}</code> from a task when you start a session. Available variables: {TEMPLATE_VARIABLES.join(', ')}.
          </p>
        </div>
        <Unreadable records={unreadable} />
        {phases.map(phase => (
          <section key={phase} aria-labelledby={`phase-${phase}`} className="grid gap-2">
            <h2 id={`phase-${phase}`} className="text-sm font-semibold">{phaseTitle(phase)}</h2>
            <ul className="grid gap-2">
              {templates.filter(template => template.phase === phase).map(template => (
                <li key={template.id} className="rounded-lg border">
                  <details>
                    <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                      <span className="font-medium">{template.title}</span>
                      <span className="font-mono text-xs text-muted-foreground">{template.id}</span>
                      <Badge variant={template.builtIn ? 'secondary' : 'outline'}>{template.builtIn ? 'Built-in' : 'Yours'}</Badge>
                    </summary>
                    <div className="grid gap-2 border-t px-3 py-2">
                      {template.description ? <p className="text-sm text-muted-foreground">{template.description}</p> : null}
                      <pre tabIndex={0} aria-label={`Source of ${template.title}`} className="max-h-96 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50">{template.source}</pre>
                      <p className="text-xs text-muted-foreground">SHA-256 {template.hash.slice(0, 12)}…{template.builtIn ? ' · generated from the harness skill of the same name' : ''}</p>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </section>

      <section aria-labelledby="editor-heading" className="grid gap-3">
        <h2 id="editor-heading" className="text-lg font-semibold tracking-tight">Write or replace a template</h2>
        <PromptEditor templates={templates.map(({ id, title, source, builtIn }) => ({ id, title, source, builtIn }))} />
      </section>
      </PageBody>
    </>
  );
}
