'use client';

import { useState, type SubmitEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { TaskRecord } from '@ax-harness/core';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Field, FormError, Select, TextArea } from '@/components/fields';
import { send } from '@/lib/client/api';

const TITLE_LIMIT = 200;

/**
 * Splits pasted task text: the first non-empty line is the title, everything after it
 * the description. A first line too long for a title is shortened, and kept whole in
 * the description so nothing pasted is lost.
 */
export function splitCapture(text: string): { title: string; description: string } {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const first = lines.findIndex(line => line.trim() !== '');
  if (first === -1) return { title: '', description: '' };
  const line = lines[first]!.replace(/\s+/g, ' ').trim();
  const rest = lines.slice(first + 1).join('\n').trim();
  if (line.length <= TITLE_LIMIT) return { title: line, description: rest };
  return { title: `${line.slice(0, TITLE_LIMIT - 1).trimEnd()}…`, description: [line, rest].filter(Boolean).join('\n\n') };
}

export function QuickCapture({ projects, defaultProjectId }: { projects: { id: string; name: string }[]; defaultProjectId: string | null }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [projectId, setProjectId] = useState(defaultProjectId ?? projects[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const { title, description } = splitCapture(text);
    if (!title) {
      setError('Paste or type the task first.');
      return;
    }
    setBusy(true);
    setError(null);
    const result = await send<{ task: TaskRecord }>('POST', '/api/tasks', { projectId, title, description });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push(`/tasks/${result.data.task.id}`);
  }

  return (
    <form onSubmit={submit} aria-label="Capture a task" className="grid gap-3">
      <Field label="New task" htmlFor="capture-text" hint="Paste the assigned task. The first line becomes its name; the rest is kept as its details.">
        <TextArea id="capture-text" value={text} onChange={event => setText(event.target.value)} className="min-h-28" placeholder={'Add order cancellation\nPENDING and PAID orders can be cancelled…'} />
      </Field>
      {projects.length > 1 ? (
        <Field label="Project" htmlFor="capture-project">
          <Select id="capture-project" value={projectId} onChange={event => setProjectId(event.target.value)}>
            {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          </Select>
        </Field>
      ) : null}
      <FormError message={error} />
      <div>
        <Button type="submit" disabled={busy || !projectId}>{busy ? 'Creating…' : 'Create and open'}</Button>
      </div>
    </form>
  );
}
