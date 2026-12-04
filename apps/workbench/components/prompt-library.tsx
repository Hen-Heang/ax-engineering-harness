'use client';

import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { Badge } from '@ax-harness/reference/components/ui/badge';
import { buttonVariants } from '@ax-harness/reference/components/ui/button';
import { Field, Select } from '@/components/fields';
import { TemplateInputs, type InputValues } from '@/components/template-inputs';
import { preview } from '@/lib/client/api';
import type { RenderedTemplate, TemplateSummary } from '@/lib/client/types';
import { filterTemplates, NO_FILTER, templatePhases, versionLabel, type TemplateFilter, type TemplateSource } from '@/lib/template-filter';

/*
 * The Prompt Library's list: search and filter the templates, read each one's purpose,
 * values, version and source, preview it against one of the person's open tasks, and
 * start a session with it from Home. Previewing renders through the same route a
 * session uses and sends nothing to any assistant.
 */

export interface LibraryTemplate extends TemplateSummary {
  source: string;
}

export interface PreviewTask {
  id: string;
  title: string;
  projectName: string;
}

function Preview({ template, tasks }: { template: LibraryTemplate; tasks: PreviewTask[] }) {
  const id = useId();
  const [taskId, setTaskId] = useState('');
  const [inputs, setInputs] = useState<InputValues>({});
  const [rendered, setRendered] = useState<{ key: string; value: RenderedTemplate | null; error: string | null } | null>(null);
  const inputsKey = JSON.stringify(Object.fromEntries(template.inputs.map(name => [name, inputs[name] ?? ''])));
  const key = `${template.id}:${taskId}:${inputsKey}`;

  useEffect(() => {
    if (!taskId) return;
    let current = true;
    const timer = window.setTimeout(() => void preview<RenderedTemplate>('/api/prompts/render', {
      templateId: template.id, taskId, inputs: JSON.parse(inputsKey),
    }).then(reply => {
      if (!current) return;
      setRendered(reply.ok ? { key, value: reply.data, error: null } : { key, value: null, error: reply.error });
    }), template.inputs.length ? 300 : 0);
    return () => { current = false; window.clearTimeout(timer); };
  }, [key, taskId, template.id, template.inputs.length, inputsKey]);

  if (tasks.length === 0) return <p className="text-xs text-muted-foreground">Create a task to preview this template with real values.</p>;
  const shown = taskId && rendered?.key === key ? rendered : null;
  return (
    <div className="grid gap-2">
      <Field label="Preview with a task" htmlFor={`${id}-task`}>
        <Select id={`${id}-task`} value={taskId} onChange={event => setTaskId(event.target.value)}>
          <option value="">Choose an open task…</option>
          {tasks.map(task => <option key={task.id} value={task.id}>{task.title} · {task.projectName}</option>)}
        </Select>
      </Field>
      {taskId ? <TemplateInputs names={template.inputs} values={inputs} onChange={setInputs} missing={shown?.value?.missing ?? []} /> : null}
      {taskId && !shown ? <p className="text-xs text-muted-foreground" aria-live="polite">Rendering…</p> : null}
      {shown?.error ? <p role="alert" className="text-sm text-destructive">{shown.error}</p> : null}
      {shown?.value ? (
        <>
          {shown.value.missing.length ? (
            <p role="alert" className="text-sm text-destructive">Not filled in yet: {shown.value.missing.join(', ')}. A session could not be started until they are.</p>
          ) : null}
          {shown.value.empty.length ? <p className="text-xs text-muted-foreground">Empty, sent as “(none recorded)”: {shown.value.empty.join(', ')}.</p> : null}
          <pre tabIndex={0} aria-label={`${template.title} rendered for the chosen task`} className="max-h-96 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {shown.value.text}
          </pre>
        </>
      ) : null}
    </div>
  );
}

export function PromptLibrary({ templates, tasks }: { templates: LibraryTemplate[]; tasks: PreviewTask[] }) {
  const [filter, setFilter] = useState<TemplateFilter>(NO_FILTER);
  const base = useId();
  const phases = templatePhases(templates);
  const shown = filterTemplates(templates, filter);
  const filtering = filter.query.trim() !== '' || filter.phase !== 'all' || filter.source !== 'all';

  return (
    <div className="grid gap-4">
      <div role="search" aria-label="Templates" className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <label htmlFor={`${base}-query`} className="sr-only">Search templates</label>
        <input
          id={`${base}-query`}
          type="search"
          value={filter.query}
          onChange={event => setFilter(current => ({ ...current, query: event.target.value }))}
          placeholder="Search by name, purpose, skill or #tag"
          autoComplete="off"
          className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        <label htmlFor={`${base}-phase`} className="sr-only">Filter by phase</label>
        <Select id={`${base}-phase`} value={filter.phase} onChange={event => setFilter(current => ({ ...current, phase: event.target.value }))} className="sm:w-44">
          <option value="all">All phases</option>
          {phases.map(phase => <option key={phase.id} value={phase.id}>{phase.title}</option>)}
        </Select>
        <label htmlFor={`${base}-source`} className="sr-only">Filter by source</label>
        <Select id={`${base}-source`} value={filter.source} onChange={event => setFilter(current => ({ ...current, source: event.target.value as TemplateSource }))} className="sm:w-36">
          <option value="all">All templates</option>
          <option value="built-in">Built-in</option>
          <option value="yours">Yours</option>
        </Select>
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {filtering ? `${shown.length} of ${templates.length} templates match.` : `${templates.length} templates.`}
      </p>

      {shown.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">No template matches. Clear the search or the filters.</p>
      ) : phases.filter(phase => shown.some(template => template.phase === phase.id)).map(phase => (
        <section key={phase.id} aria-labelledby={`${base}-phase-${phase.id}`} className="grid gap-2">
          <h2 id={`${base}-phase-${phase.id}`} className="text-sm font-semibold">{phase.title}</h2>
          <ul className="grid gap-2">
            {shown.filter(template => template.phase === phase.id).map(template => (
              <li key={template.id} className="rounded-lg border">
                <details>
                  <summary className="grid cursor-pointer gap-1 px-3 py-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{template.title}</span>
                      <span className="font-mono text-xs text-muted-foreground">{template.id}</span>
                      <Badge variant={template.builtIn ? 'secondary' : 'outline'}>{template.builtIn ? 'Built-in' : 'Yours'}</Badge>
                      {template.tags.map(tag => <span key={tag} className="font-mono text-xs text-muted-foreground">#{tag}</span>)}
                    </span>
                    {template.description ? <span className="text-sm text-muted-foreground">{template.description}</span> : null}
                  </summary>
                  <div className="grid gap-3 border-t px-3 py-3">
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
                      <dt className="text-muted-foreground">Fills</dt>
                      <dd className="font-mono break-words">{template.variables.length ? template.variables.join(', ') : 'no values'}</dd>
                      <dt className="text-muted-foreground">You fill in</dt>
                      <dd className="font-mono break-words">{template.inputs.length ? template.inputs.map(name => `input.${name}`).join(', ') : 'nothing'}</dd>
                      <dt className="text-muted-foreground">Version</dt>
                      <dd><span className="font-mono">{versionLabel(template.hash)}</span> <span className="text-muted-foreground">(SHA-256 of the source; each session records the version it used)</span></dd>
                      <dt className="text-muted-foreground">Origin</dt>
                      <dd>{template.builtIn ? `Generated from the harness skill ${template.skill ?? template.id}` : 'Your template, in the data home'}</dd>
                    </dl>
                    <div>
                      <Link href={`/?template=${encodeURIComponent(template.id)}`} className={buttonVariants({ size: 'sm' })}>Use in a new session</Link>
                    </div>
                    <Preview template={template} tasks={tasks} />
                    <details className="text-xs">
                      <summary className="cursor-pointer text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">Template source</summary>
                      <pre tabIndex={0} aria-label={`Source of ${template.title}`} className="mt-2 max-h-96 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50">{template.source}</pre>
                    </details>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
