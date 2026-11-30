import { ChevronRight, Circle, CircleCheck, CircleDot } from 'lucide-react';
import { groupIndexOf, PHASE_GROUPS } from '@/lib/phase-groups';
import { cn } from '@ax-harness/reference/lib/utils';

/**
 * Where the task stands, as seven working phases. The exact lifecycle state is spelled
 * out underneath, because that is what the record stores and what moves are checked
 * against. Wraps instead of scrolling, so nothing is hidden on a phone.
 */
export function PhaseStepper({ state, stateTitle, position, total }: { state: string; stateTitle: string; position: number; total: number }) {
  const current = groupIndexOf(state);
  return (
    <nav aria-label="Lifecycle" className="grid grid-cols-1 gap-1.5">
      <ol className="flex flex-wrap items-center gap-y-1">
        {PHASE_GROUPS.map((group, index) => {
          const done = index < current;
          const here = index === current;
          const Icon = done ? CircleCheck : here ? CircleDot : Circle;
          return (
            <li key={group.id} className="flex items-center">
              <span
                aria-current={here ? 'step' : undefined}
                className={cn(
                  'flex h-7 items-center gap-1.5 rounded-md px-2 text-xs',
                  here ? 'bg-accent font-medium text-accent-foreground' : done ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                <Icon className={cn('size-3.5', here && 'text-primary')} aria-hidden />
                {group.title}
                {done ? <span className="sr-only"> (done)</span> : null}
              </span>
              {index < PHASE_GROUPS.length - 1 ? <ChevronRight className="mx-0.5 size-3 text-border" aria-hidden /> : null}
            </li>
          );
        })}
      </ol>
      <p className="px-2 text-xs text-muted-foreground">
        Lifecycle state: <span data-testid="lifecycle-state" className="font-medium text-foreground">{stateTitle}</span> ({position} of {total})
      </p>
    </nav>
  );
}
