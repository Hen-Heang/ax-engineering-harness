'use client';

import { useState } from 'react';
import type { HandoffRecord } from '@ax-harness/core';
import { Button } from '@ax-harness/reference/components/ui/button';
import { CopyButton } from '@/components/copy-button';
import { FormError } from '@/components/fields';
import { get } from '@/lib/client/api';

interface HandoffReply { record: HandoffRecord; markdown: string; worktreeRead: boolean }

/**
 * Builds the task's structured handoff on request, from the records as they are now.
 * It is shown, copied or downloaded; nothing is stored, so it can never go stale on disk.
 */
export function TaskHandoff({ taskId }: { taskId: string }) {
  const [reply, setReply] = useState<HandoffReply | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function prepare() {
    setBusy(true);
    setError(null);
    const result = await get<HandoffReply>(`/api/tasks/${encodeURIComponent(taskId)}/handoff`);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setReply(result.data);
  }

  function download() {
    if (!reply) return;
    const url = URL.createObjectURL(new Blob([reply.markdown], { type: 'text/markdown' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${reply.record.id}.md`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section aria-labelledby="task-handoff-heading" className="grid min-w-0 gap-3 border-t pt-6">
      <div>
        <h2 id="task-handoff-heading" className="text-sm font-semibold">Handoff</h2>
        <p className="mt-1 text-xs text-muted-foreground">A structured summary for the next session or tool, built from the task, its review, the attached run and the repository. An assistant&rsquo;s statements are marked as claims.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => void prepare()} disabled={busy}>{busy ? 'Preparing…' : reply ? 'Prepare again' : 'Prepare handoff'}</Button>
        {reply ? (
          <>
            <Button type="button" variant="ghost" onClick={download}>Download .md</Button>
            <CopyButton value={reply.markdown} label="Copy handoff Markdown" />
          </>
        ) : null}
      </div>
      <FormError message={error} />
      {reply ? (
        <>
          <p role="status" className="text-xs text-muted-foreground">
            Status: {reply.record.status}.{reply.worktreeRead ? '' : ' The repository could not be read, so changed files are missing.'}
          </p>
          <pre aria-label="Handoff Markdown" tabIndex={0} className="max-h-96 max-w-full overflow-auto rounded-lg border bg-muted/40 p-3 text-xs whitespace-pre-wrap break-words outline-none focus-visible:ring-2 focus-visible:ring-ring">{reply.markdown}</pre>
        </>
      ) : null}
    </section>
  );
}
