import { TriangleAlert } from 'lucide-react';
import type { UnreadableRecord } from '@/lib/server/store';

/** Records on disk that did not validate. Shown, never silently dropped or repaired. */
export function Unreadable({ records }: { records: UnreadableRecord[] }) {
  if (records.length === 0) return null;
  return (
    <div role="alert" className="flex gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
      <div className="min-w-0">
        <p className="font-medium text-destructive">Some stored records could not be read and are not shown.</p>
        <ul className="mt-1 grid grid-cols-1 gap-0.5 text-muted-foreground">
          {records.map(record => <li key={record.file} className="break-all"><span className="font-mono text-xs">{record.file}</span>: {record.reason}</li>)}
        </ul>
      </div>
    </div>
  );
}
