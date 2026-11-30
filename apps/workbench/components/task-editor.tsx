'use client';

import { useState, type SubmitEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { AcceptanceCheck, TaskRecord } from '@ax-harness/core';
import { Button } from '@/components/ui/button';
import { Field, FormError, Select, TextArea, TextInput } from '@/components/fields';
import { send } from '@/lib/client/api';

const STATUSES: TaskRecord['status'][] = ['open', 'blocked', 'done', 'abandoned'];
const CHECK_STATES: { value: AcceptanceCheck['state']; label: string }[] = [
  { value: 'unrun', label: 'Unrun' },
  { value: 'passed', label: 'Passed' },
  { value: 'failed', label: 'Failed' },
  { value: 'unavailable', label: 'Unavailable' },
];

type DraftCheck = { id?: string; key: string; text: string; state: AcceptanceCheck['state'] };

export interface PhaseOption {
  id: string;
  title: string;
  failurePath: boolean;
}

export function TaskEditor({ task, phaseOptions }: { task: TaskRecord; phaseOptions: PhaseOption[] }) {
  const router = useRouter();
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [status, setStatus] = useState(task.status);
  const [phase, setPhase] = useState(task.phase);
  const [checks, setChecks] = useState<DraftCheck[]>(task.acceptanceChecks.map(check => ({ ...check, key: check.id })));
  const [newCheck, setNewCheck] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function updateCheck(key: string, change: Partial<DraftCheck>) {
    setChecks(current => current.map(check => (check.key === key ? { ...check, ...change } : check)));
  }

  function addCheck() {
    const text = newCheck.trim();
    if (!text) return;
    setChecks(current => [...current, { key: `new-${Date.now()}`, text, state: 'unrun' }]);
    setNewCheck('');
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(null);
    const result = await send<{ task: TaskRecord }>('PATCH', `/api/tasks/${task.id}`, {
      title,
      description,
      status,
      phase,
      acceptanceChecks: checks.map(check => ({ ...(check.id ? { id: check.id } : {}), text: check.text, state: check.state })),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setChecks(result.data.task.acceptanceChecks.map(check => ({ ...check, key: check.id })));
    setSaved(`Saved ${new Date(result.data.task.updatedAt).toLocaleTimeString()}`);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-5" aria-label="Edit task">
      <Field label="Title" htmlFor="edit-title">
        <TextInput id="edit-title" value={title} onChange={event => setTitle(event.target.value)} maxLength={200} required />
      </Field>
      <Field label="Description" htmlFor="edit-description">
        <TextArea id="edit-description" value={description} onChange={event => setDescription(event.target.value)} maxLength={8000} className="min-h-32" />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Phase" htmlFor="edit-phase" hint="Only moves the lifecycle permits are offered.">
          <Select id="edit-phase" value={phase} onChange={event => setPhase(event.target.value)}>
            {phaseOptions.map(option => (
              <option key={option.id} value={option.id}>
                {option.title}{option.id === task.phase ? ' (current)' : option.failurePath ? ' (failure path)' : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Status" htmlFor="edit-status">
          <Select id="edit-status" value={status} onChange={event => setStatus(event.target.value as TaskRecord['status'])}>
            {STATUSES.map(value => <option key={value} value={value}>{value[0]!.toUpperCase() + value.slice(1)}</option>)}
          </Select>
        </Field>
      </div>

      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Acceptance checks</legend>
        <p className="text-xs text-muted-foreground">
          States are what you record. They are not evidence that a check ran; linking real results arrives in a later phase.
        </p>
        {checks.length === 0 ? <p className="text-sm text-muted-foreground">No acceptance checks yet.</p> : null}
        <ul className="grid gap-2">
          {checks.map((check, index) => (
            <li key={check.key} className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-center">
              <TextInput aria-label={`Check ${index + 1} text`} value={check.text} onChange={event => updateCheck(check.key, { text: event.target.value })} maxLength={320} required />
              <Select aria-label={`Check ${index + 1} state`} value={check.state} onChange={event => updateCheck(check.key, { state: event.target.value as AcceptanceCheck['state'] })}>
                {CHECK_STATES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </Select>
              <Button type="button" variant="ghost" size="sm" onClick={() => setChecks(current => current.filter(item => item.key !== check.key))}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <TextInput aria-label="New acceptance check" value={newCheck} onChange={event => setNewCheck(event.target.value)} placeholder="Add a check" maxLength={320}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addCheck(); } }} />
          <Button type="button" variant="outline" onClick={addCheck}>Add</Button>
        </div>
      </fieldset>

      <FormError message={error} />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</Button>
        {saved ? <span role="status" className="text-sm text-muted-foreground">{saved}</span> : null}
      </div>
    </form>
  );
}
