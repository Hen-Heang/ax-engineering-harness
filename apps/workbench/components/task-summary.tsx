import Link from 'next/link';
import type { ReactNode } from 'react';
import { Circle, CircleCheck, CircleSlash, CircleX } from 'lucide-react';
import type { AcceptanceCheck, TaskRecord } from '@ax-harness/core';
import { Badge } from '@ax-harness/reference/components/ui/badge';
import { capitalise, formatWhen } from '@/lib/format';
import { groupOf } from '@/lib/phase-groups';
import { cn } from '@ax-harness/reference/lib/utils';

/*
 * Pure presentation, usable from server and client components alike: nothing here
 * imports core at run time, so a client component can render these too.
 */

const STATUS_STYLE: Record<TaskRecord['status'], { badge: string; dot: string }> = {
  open: { badge: 'border-border text-foreground', dot: 'bg-primary' },
  blocked: { badge: 'border-warning/50 text-warning', dot: 'bg-warning' },
  done: { badge: 'border-success/50 text-success', dot: 'bg-success' },
  abandoned: { badge: 'border-border text-muted-foreground', dot: 'bg-muted-foreground' },
};

/** Status is a word and a dot, never colour alone. */
export function StatusBadge({ status }: { status: TaskRecord['status'] }) {
  const style = STATUS_STYLE[status];
  return (
    <Badge variant="outline" className={cn('h-5 gap-1.5 rounded-md bg-transparent', style.badge)}>
      <span aria-hidden className={cn('size-1.5 rounded-full', style.dot)} />
      {capitalise(status)}
    </Badge>
  );
}

const CHECK_STYLE: Record<AcceptanceCheck['state'], { Icon: typeof Circle; className: string }> = {
  unrun: { Icon: Circle, className: 'text-muted-foreground' },
  passed: { Icon: CircleCheck, className: 'text-success' },
  failed: { Icon: CircleX, className: 'text-destructive' },
  unavailable: { Icon: CircleSlash, className: 'text-warning' },
};

export function CheckState({ state }: { state: AcceptanceCheck['state'] }) {
  const { Icon, className } = CHECK_STYLE[state];
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1 text-xs', className)}>
      <Icon className="size-3.5" aria-hidden />
      {capitalise(state)}
    </span>
  );
}

export function checkTally(task: TaskRecord): string {
  const total = task.acceptanceChecks.length;
  if (total === 0) return 'No checks';
  const passed = task.acceptanceChecks.filter(check => check.state === 'passed').length;
  return `${passed}/${total} checks marked passed`;
}

export function isActive(task: TaskRecord): boolean {
  return task.status === 'open' || task.status === 'blocked';
}

/**
 * One task in a list: title and status on the first line, where it stands on the
 * second. `phaseLabel` is the exact lifecycle state's title, supplied by the server.
 */
export function TaskRow({ task, phaseLabel, projectName }: { task: TaskRecord; phaseLabel: string; projectName?: string | undefined }) {
  const group = groupOf(task.phase);
  return (
    <li>
      <Link
        href={`/tasks/${task.id}`}
        className="grid grid-cols-1 gap-0.5 px-3 py-2.5 outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="flex min-w-0 items-center justify-between gap-3">
          <span className="min-w-0 truncate font-medium">{task.title}</span>
          <StatusBadge status={task.status} />
        </span>
        <span className="min-w-0 text-xs text-muted-foreground">
          {[
            projectName,
            group && group.title !== phaseLabel ? `${group.title}: ${phaseLabel}` : phaseLabel,
            checkTally(task),
            `updated ${formatWhen(task.updatedAt)}`,
          ].filter(Boolean).join(' · ')}
        </span>
      </Link>
    </li>
  );
}

/** A bordered list whose rows are divided, not boxed one by one. */
export function RowList({ children, label }: { children: ReactNode; label?: string }) {
  return <ul aria-label={label} className="divide-y overflow-hidden rounded-lg border">{children}</ul>;
}
