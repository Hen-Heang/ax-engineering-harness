import type { CapabilityEnforcement, DeliveryArea } from '@ax-harness/core';
import { Badge } from '@/components/ui/badge';

/**
 * The delivery workflows, grouped from the enforcement table itself.
 *
 * Each row's status comes from what the harness checks, not from what the policy
 * declares: a capability no command enforces is Planned, however its policy row
 * reads, and production deployment shows Denied because nothing reaches it.
 */

const AREAS: { id: DeliveryArea; title: string; summary: string }[] = [
  { id: 'git', title: 'Git workflow', summary: 'ax git: new working branch, exact files, non-forced push.' },
  { id: 'pull-request', title: 'PR workflow', summary: 'ax pr: one approval per repository, head, base, and commit. No merge.' },
  { id: 'ci', title: 'CI inspection', summary: 'ax ci: pending and absent CI are never reported as passed.' },
  { id: 'deployment', title: 'Deployment', summary: 'ax deploy: exact pushed commits to declared targets. Production denied.' },
];

const STATUS: Record<CapabilityEnforcement['executable'], { label: string; variant: 'default' | 'secondary' | 'outline' }> = {
  yes: { label: 'Implemented', variant: 'default' },
  'requires-approval': { label: 'Requires approval', variant: 'secondary' },
  // Outline rather than destructive: the destructive tint fails contrast at badge size.
  denied: { label: 'Denied', variant: 'outline' },
  no: { label: 'Planned', variant: 'outline' },
};

export function DeliveryWorkflows({ rows }: { rows: CapabilityEnforcement[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {AREAS.map(area => {
        const members = rows.filter(row => row.area === area.id);
        return (
          <section key={area.id} aria-labelledby={`delivery-${area.id}`} className="flex min-w-0 flex-col gap-3 rounded-lg border px-4 py-4">
            <div className="flex flex-col gap-1">
              <h3 id={`delivery-${area.id}`} className="text-sm font-semibold tracking-tight">{area.title}</h3>
              <p className="text-sm text-muted-foreground text-pretty">{area.summary}</p>
            </div>
            <ul className="flex flex-col gap-2">
              {members.map(row => {
                const status = STATUS[row.executable];
                return (
                  <li key={row.capability.id} className="flex flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <code className="font-mono text-xs">{row.capability.id}</code>
                      <Badge variant={status.variant} className="font-normal">{status.label}</Badge>
                    </span>
                    <span className="text-xs text-muted-foreground text-pretty">{row.note}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
