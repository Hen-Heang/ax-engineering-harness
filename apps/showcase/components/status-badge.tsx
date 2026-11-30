import { cn } from '@ax-harness/reference/lib/utils';
import type { Status } from '@/lib/content';

const STYLE: Record<Status, string> = {
  Implemented: 'border-success/40 text-success',
  Experimental: 'border-warning/40 text-warning',
  Planned: 'border-border text-muted-foreground border-dashed',
};

/** Implemented, Experimental or Planned — the only three labels this site uses. */
export function StatusBadge({ status, className }: { status: Status; className?: string }) {
  return (
    <span className={cn('inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-[0.6875rem] font-medium whitespace-nowrap', STYLE[status], className)}>
      {status}
    </span>
  );
}
