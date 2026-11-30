import type { StackEvidence } from '@/lib/server/evidence';

/** Found areas first, then one line naming everything the inventory could not establish. */
export function StackEvidenceView({ evidence }: { evidence: StackEvidence }) {
  if (!evidence.ok) {
    return <p className="text-sm text-destructive">The registered directory could not be inspected. It may have moved or been deleted.</p>;
  }
  return (
    <div className="grid grid-cols-1 gap-2 text-sm">
      {evidence.found.length > 0 ? (
        <dl className="grid grid-cols-1 gap-1.5">
          {evidence.found.map(area => (
            <div key={area.id} className="grid grid-cols-1 gap-0.5">
              <dt className="font-medium">{area.title}</dt>
              <dd className="text-muted-foreground">{area.summary}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-muted-foreground">The inventory found no known manifest or configuration file.</p>
      )}
      {evidence.unknown.length > 0 ? (
        <p className="text-xs text-muted-foreground">Unknown: {evidence.unknown.join(', ')}</p>
      ) : null}
      <p className="text-xs text-muted-foreground">From the harness inventory: known manifests and configuration only, no source code.</p>
    </div>
  );
}
