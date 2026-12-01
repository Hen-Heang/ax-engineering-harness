'use client';

import { useState } from 'react';
import type { Finding, TaskReviewRecord } from '@ax-harness/core';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Field, FormError, Select, TextArea, TextInput } from '@/components/fields';
import { send } from '@/lib/client/api';

/**
 * Review findings: what a person noticed in the changes, with a severity. A blocking
 * finding keeps the task from being accepted until it is resolved.
 *
 * Several panels show the same review, so a change is announced with a window event
 * and each panel reads the record again; none of them keeps its own copy of the truth.
 */

export const REVIEW_CHANGED = 'ax-review-changed';

export function announceReviewChange(): void {
  window.dispatchEvent(new Event(REVIEW_CHANGED));
}

const SEVERITY_LABEL: Record<Finding['severity'], string> = { blocking: 'Blocking', 'should-fix': 'Should fix', note: 'Note' };
const SEVERITY_CLASS: Record<Finding['severity'], string> = {
  blocking: 'border-destructive/40 text-destructive',
  'should-fix': 'border-warning/50 text-warning',
  note: 'text-muted-foreground',
};

export function SeverityBadge({ severity }: { severity: Finding['severity'] }) {
  return <span className={`inline-flex shrink-0 rounded border px-1.5 py-0.5 text-xs ${SEVERITY_CLASS[severity]}`}>{SEVERITY_LABEL[severity]}</span>;
}

export function FindingList({ taskId, findings, showPath = true }: { taskId: string; findings: readonly Finding[]; showPath?: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function setStatus(finding: Finding, status: Finding['status']) {
    setBusy(finding.id);
    setError(null);
    const result = await send('POST', `/api/tasks/${encodeURIComponent(taskId)}/review`, { action: 'finding-status', findingId: finding.id, status });
    setBusy(null);
    if (!result.ok) setError(result.error);
    else announceReviewChange();
  }

  if (findings.length === 0) return null;
  return (
    <div className="grid gap-2">
      <ul aria-label="Review findings" className="divide-y rounded-lg border">
        {findings.map(finding => (
          <li key={finding.id} className="flex min-w-0 flex-wrap items-start justify-between gap-2 px-3 py-2">
            <div className="grid min-w-0 flex-1 gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <SeverityBadge severity={finding.severity} />
                {showPath && finding.path ? <span className="break-all font-mono text-xs">{finding.path}{finding.line ? `:${finding.line}` : ''}</span> : null}
                {!showPath && finding.line ? <span className="font-mono text-xs">line {finding.line}</span> : null}
                {finding.status === 'resolved' ? <span className="text-xs text-muted-foreground">Resolved</span> : null}
              </div>
              <p className={`text-sm whitespace-pre-wrap break-words ${finding.status === 'resolved' ? 'text-muted-foreground line-through' : ''}`}>{finding.text}</p>
            </div>
            <Button type="button" size="sm" variant="ghost" disabled={busy === finding.id} onClick={() => setStatus(finding, finding.status === 'open' ? 'resolved' : 'open')}>
              {finding.status === 'open' ? 'Resolve' : 'Reopen'}
            </Button>
          </li>
        ))}
      </ul>
      <FormError message={error} />
    </div>
  );
}

export function AddFinding({ taskId, path }: { taskId: string; path: string | null }) {
  const [open, setOpen] = useState(false);
  const [severity, setSeverity] = useState<Finding['severity']>('should-fix');
  const [line, setLine] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idBase = `finding-${(path ?? 'general').replace(/[^A-Za-z0-9]+/g, '-')}`;

  async function add() {
    setBusy(true);
    setError(null);
    const result = await send<{ review: TaskReviewRecord }>('POST', `/api/tasks/${encodeURIComponent(taskId)}/review`, {
      action: 'finding', path, severity, text, ...(path && line.trim() ? { line: line.trim() } : {}),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setText('');
    setLine('');
    setOpen(false);
    announceReviewChange();
  }

  if (!open) {
    return (
      <div>
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>{path ? 'Add finding for this file' : 'Add finding'}</Button>
      </div>
    );
  }
  return (
    <div className="grid gap-3 rounded-lg border p-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,8rem)]">
        <Field label="Severity" htmlFor={`${idBase}-severity`}>
          <Select id={`${idBase}-severity`} value={severity} onChange={event => setSeverity(event.target.value as Finding['severity'])}>
            <option value="blocking">Blocking</option>
            <option value="should-fix">Should fix</option>
            <option value="note">Note</option>
          </Select>
        </Field>
        {path ? (
          <Field label="Line (optional)" htmlFor={`${idBase}-line`}>
            <TextInput id={`${idBase}-line`} inputMode="numeric" value={line} onChange={event => setLine(event.target.value)} />
          </Field>
        ) : null}
      </div>
      <Field label="Finding" htmlFor={`${idBase}-text`}>
        <TextArea id={`${idBase}-text`} value={text} maxLength={1000} onChange={event => setText(event.target.value)} className="min-h-20" />
      </Field>
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={add} disabled={busy || text.trim() === ''}>{busy ? 'Saving…' : 'Save finding'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </div>
  );
}
