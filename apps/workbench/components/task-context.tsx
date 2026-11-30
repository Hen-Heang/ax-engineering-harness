import Link from 'next/link';
import type { ReactNode } from 'react';
import type { TaskRecord, WorkbenchProject } from '@ax-harness/core';
import { CopyButton } from '@/components/copy-button';
import { StackEvidenceView } from '@/components/stack-evidence';
import { formatWhen } from '@/lib/format';
import type { StackEvidence } from '@/lib/server/evidence';

export interface LifecycleContext {
  title: string;
  description: string;
  approval: 'ahead' | 'current' | 'passed';
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-2">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </div>
  );
}

const APPROVAL = {
  ahead: 'Not reached yet. A person approves the change after review.',
  current: 'Waiting for a person to accept or reject the change.',
  passed: 'The task has moved past the approval step.',
} as const;

/**
 * Secondary facts about a task: where it lives, what the inventory knows about the
 * stack, the exact lifecycle state, and the record itself. Nothing here is an action,
 * so it can be hidden without losing anything you need to work.
 */
export function TaskContext({ task, project, evidence, lifecycle }: {
  task: TaskRecord;
  project: WorkbenchProject | undefined;
  evidence: StackEvidence | undefined;
  lifecycle: LifecycleContext;
}) {
  return (
    <div className="grid grid-cols-1 gap-6 text-sm">
      <Block title="Project">
        {project ? (
          <div className="grid grid-cols-1 gap-1">
            <Link href={`/projects/${project.id}`} className="w-fit rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              {project.name}
            </Link>
            <p className="flex items-start gap-1 text-xs text-muted-foreground">
              <span className="min-w-0 pt-1 font-mono break-all">{project.root}</span>
              <CopyButton value={project.root} label="Copy repository path" />
            </p>
          </div>
        ) : (
          <p className="text-destructive">Project “{task.projectId}” is no longer registered.</p>
        )}
      </Block>

      {evidence ? (
        <Block title="Stack">
          <StackEvidenceView evidence={evidence} />
        </Block>
      ) : null}

      <Block title="Lifecycle">
        <div className="grid grid-cols-1 gap-1">
          <p className="font-medium">{lifecycle.title}</p>
          <p className="text-muted-foreground">{lifecycle.description}</p>
        </div>
        <dl className="grid grid-cols-1 gap-1.5">
          <div className="grid grid-cols-1 gap-0.5">
            <dt className="text-xs font-medium">Human approval</dt>
            <dd className="text-muted-foreground">{APPROVAL[lifecycle.approval]}</dd>
          </div>
          <div className="grid grid-cols-1 gap-0.5">
            <dt className="text-xs font-medium">Phase history</dt>
            <dd className="text-muted-foreground">Not recorded. A task keeps only its current state.</dd>
          </div>
        </dl>
      </Block>

      <Block title="Record">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Created</dt><dd>{formatWhen(task.createdAt)}</dd>
          <dt className="text-muted-foreground">Updated</dt><dd>{formatWhen(task.updatedAt)}</dd>
          <dt className="text-muted-foreground">ID</dt>
          <dd className="flex items-center gap-1"><span className="font-mono">{task.id}</span><CopyButton value={task.id} label="Copy task ID" className="size-6" /></dd>
        </dl>
      </Block>
    </div>
  );
}
