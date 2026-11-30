import type { TaskRecord } from '@ax-harness/core';
import { Badge } from '@/components/ui/badge';

const STATUS_VARIANT = { open: 'secondary', blocked: 'destructive', done: 'outline', abandoned: 'ghost' } as const;

export function StatusBadge({ status }: { status: TaskRecord['status'] }) {
  return <Badge variant={STATUS_VARIANT[status]}>{status[0]!.toUpperCase() + status.slice(1)}</Badge>;
}

export function checkTally(task: TaskRecord): string {
  const total = task.acceptanceChecks.length;
  if (total === 0) return 'No checks';
  const passed = task.acceptanceChecks.filter(check => check.state === 'passed').length;
  return `${passed}/${total} checks marked passed`;
}
