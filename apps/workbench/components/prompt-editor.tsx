'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { PromptTemplate } from '@ax-harness/core';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Field, FormError, Select, TextArea } from '@/components/fields';
import { send } from '@/lib/client/api';

const BLANK = [
  '---',
  'id: my-template',
  'title: My template',
  'description: What this prompt is for.',
  'tags: review',
  '---',
  'Goal: {{task.title}}',
  'Context: {{task.description}}',
  'Project: {{project.name}} at {{project.root}}',
  'Read first: {{project.instructions}}',
  '',
  'Look at {{input.file}} first.',
  '',
  'Investigate before changing anything. Cite files for every claim.',
].join('\n');

/** Saves a personal template. Starting from a built-in renames it, since built-in names are reserved. */
export function PromptEditor({ templates }: { templates: { id: string; title: string; source: string; builtIn: boolean }[] }) {
  const router = useRouter();
  const [source, setSource] = useState(BLANK);
  const [from, setFrom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function startFrom(id: string) {
    setFrom(id);
    const template = templates.find(item => item.id === id);
    if (!template) {
      setSource(BLANK);
      return;
    }
    setSource(template.builtIn ? template.source.replace(/^id: (.+)$/m, 'id: my-$1').replace(/^title: (.+)$/m, 'title: $1 (mine)') : template.source);
  }

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(null);
    const result = await send<{ template: PromptTemplate }>('POST', '/api/prompts', { source });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSaved(`Saved “${result.data.template.title}” as ${result.data.template.id}.`);
    router.refresh();
  }

  return (
    <div className="grid max-w-3xl gap-3">
      <Field label="Start from" htmlFor="prompt-from">
        <Select id="prompt-from" value={from} onChange={event => startFrom(event.target.value)}>
          <option value="">Blank template</option>
          {templates.map(template => <option key={template.id} value={template.id}>{template.title} ({template.builtIn ? 'built-in, saved as a copy' : 'yours, replaces it'})</option>)}
        </Select>
      </Field>
      <Field label="Template source" htmlFor="prompt-source" hint="Front matter: id and title; optionally description, tags (comma-separated), phase (a lifecycle state; leave it out for any work) and skill. In the text, {{input.name}} is a blank you fill in each time. Saving with an existing personal id replaces that template.">
        <TextArea id="prompt-source" value={source} onChange={event => setSource(event.target.value)} className="min-h-80 font-mono text-xs" spellCheck={false} />
      </Field>
      <FormError message={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={save} disabled={busy || source.trim() === ''}>{busy ? 'Saving…' : 'Save template'}</Button>
        {saved ? <span aria-live="polite" className="text-sm text-muted-foreground">{saved}</span> : null}
      </div>
    </div>
  );
}
