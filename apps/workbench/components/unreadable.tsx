import type { UnreadableRecord } from '@/lib/server/store';

/** Records on disk that did not validate. Shown, never silently dropped or repaired. */
export function Unreadable({ records }: { records: UnreadableRecord[] }) {
  if (records.length === 0) return null;
  return (
    <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
      <p className="font-medium text-destructive">Some stored records could not be read and are not shown.</p>
      <ul className="mt-1 list-disc pl-5 text-muted-foreground">
        {records.map(record => <li key={record.file}><span className="font-mono">{record.file}</span>: {record.reason}</li>)}
      </ul>
    </div>
  );
}
