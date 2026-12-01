'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export function AttachQualityRun({ taskId }: { taskId: string }) {
  const router = useRouter();
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');

  async function attach(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const runId = String(new FormData(form).get('runId') ?? '').trim();
    setWorking(true);
    setMessage('');
    try {
      const response = await fetch(`/api/tasks/${taskId}/verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId }),
      });
      if (!response.ok) {
        const result = await response.json();
        setMessage(result.error ?? 'Could not attach the run.');
        return;
      }
      form.reset();
      setMessage('Run attached.');
      router.refresh();
    } catch {
      setMessage('Could not attach the run.');
    } finally {
      setWorking(false);
    }
  }

  return (
    <form onSubmit={attach} className="space-y-2 text-sm">
      <label className="block space-y-1">
        <span className="block">CLI run ID</span>
        <input name="runId" required maxLength={40} placeholder="run-…" className="w-full max-w-sm rounded-md border bg-background px-3 py-2" />
      </label>
      <button type="submit" disabled={working} className="rounded-md border px-3 py-2 disabled:opacity-50">
        {working ? 'Attaching…' : 'Attach CLI run'}
      </button>
      <p role="status">{message}</p>
    </form>
  );
}
