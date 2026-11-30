'use client';

import { useState, type SubmitEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Field, FormError, TextArea, TextInput } from '@/components/fields';
import { send } from '@/lib/client/api';

export function NewTaskForm({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [checks, setChecks] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await send<{ task: { id: string } }>('POST', '/api/tasks', {
      projectId,
      title,
      description,
      acceptanceChecks: checks.split('\n').map(line => line.trim()).filter(Boolean),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push(`/tasks/${result.data.task.id}`);
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-3" aria-label="New task">
      <Field label="Title" htmlFor="task-title">
        <TextInput id="task-title" value={title} onChange={event => setTitle(event.target.value)} maxLength={200} required />
      </Field>
      <Field label="Description" htmlFor="task-description" hint="Requirement, scope and constraints. Keep confidential details out of personal records.">
        <TextArea id="task-description" value={description} onChange={event => setDescription(event.target.value)} maxLength={8000} />
      </Field>
      <Field label="Acceptance checks" htmlFor="task-checks" hint="One per line. Each starts unrun.">
        <TextArea id="task-checks" value={checks} onChange={event => setChecks(event.target.value)} className="min-h-20" />
      </Field>
      <FormError message={error} />
      <div><Button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create task'}</Button></div>
    </form>
  );
}
