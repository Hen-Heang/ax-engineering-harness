import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getState, isFailurePath, nextPhases, phaseTitle, RESULT_OUTPUT_SCHEMA, workflow } from '@ax-harness/core';
import { SessionWorkspace } from '@/components/session-workspace';
import { providerStatus, templateSummaries } from '@/lib/server/workspace';
import { ContextToggle } from '@/components/context-toggle';
import { Denied } from '@/components/denied';
import { PageHeader } from '@/components/page';
import { PhaseStepper } from '@/components/phase-stepper';
import { TaskContext, type LifecycleContext } from '@/components/task-context';
import { TaskDetails } from '@/components/task-editor';
import { TaskChanges } from '@/components/task-changes';
import { TaskVerification } from '@/components/task-verification';
import { TaskAcceptance } from '@/components/task-acceptance';
import { TaskHandoff } from '@/components/task-handoff';
import { TaskInspector } from '@/components/task-inspector';
import { decisionCards, needsReviewState } from '@/lib/decision-cards';
import { reviewState } from '@/lib/server/task-review';
import { qualityPlanView } from '@/lib/server/quality-run';
import { CheckState, checkTally, StatusBadge } from '@/components/task-summary';
import { formatWhen } from '@/lib/format';
import { stackEvidence } from '@/lib/server/evidence';
import { pageAccess, sessions, store } from '@/lib/server/context';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Task' };

/**
 * The task workspace: the task and its conversation in the centre, with the composer
 * at the foot of the conversation, and the engineering record (context, changes,
 * evidence, handoff) in a side panel that can be resized and put away.
 */
export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ session?: string | string[] }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const result = await store().getTask((await params).id);
  if (!result.ok) {
    if (result.error.code === 'not-found') notFound();
    return <Denied reason={result.error.message} />;
  }
  const task = result.value;
  const project = await store().getProject(task.projectId);
  const evidence = project ? await stackEvidence(project.root) : undefined;
  const plan = project ? await qualityPlanView(project, store().home) : null;
  const gates = plan?.ok ? plan.gates.filter(gate => gate.readiness === 'ready').map(gate => ({ stage: gate.stage, title: gate.title })) : [];

  const phaseOptions = [task.phase, ...nextPhases(task.phase)].map(id => ({
    id,
    title: phaseTitle(id),
    failurePath: isFailurePath(task.phase, id),
  }));
  const ids = workflow.states.map(state => state.id);
  const position = ids.indexOf(task.phase);
  const approvalAt = ids.indexOf('human-approval');
  const lifecycle: LifecycleContext = {
    title: phaseTitle(task.phase),
    description: getState(task.phase)?.description ?? '',
    approval: position < approvalAt ? 'ahead' : position === approvalAt ? 'current' : 'passed',
  };
  const context = <TaskContext task={task} project={project} evidence={evidence} lifecycle={lifecycle} />;

  // The AI session workspace: this task's sessions, newest first, with the chosen one loaded.
  const manager = sessions();
  const [{ sessions: taskSessions }, templates, providers] = await Promise.all([
    store().listSessions({ taskId: task.id }),
    templateSummaries(),
    providerStatus(),
  ]);
  const requested = (await searchParams).session;
  const chosenId = typeof requested === 'string' && taskSessions.some(item => item.id === requested) ? requested : taskSessions[0]?.id;
  let initial = null;
  if (chosenId) {
    const loaded = await manager.load(chosenId);
    if (loaded.ok) initial = { session: loaded.value, history: await manager.history(loaded.value), live: manager.isLive(chosenId) };
  }

  // The decisions this task waits on. The review state reads Git, so only the phases
  // whose cards use it read it.
  const review = project && needsReviewState(task.phase) ? await reviewState(store(), task.id) : null;
  const decisions = decisionCards({
    task,
    projectName: project?.name ?? task.projectId,
    forward: phaseOptions.filter(option => option.id !== task.phase && !option.failurePath),
    back: phaseOptions.filter(option => option.failurePath),
    sessions: taskSessions,
    review: review?.ok ? {
      decision: review.value.review.decision,
      blockers: review.value.acceptance.blockers,
      run: review.value.run.state === 'attached' ? { current: review.value.run.run.current } : review.value.run.state,
    } : null,
  });

  const evidencePanel = (
    <div className="grid grid-cols-1 gap-6">
      {project && plan ? <TaskVerification project={project} taskId={task.id} plan={plan} /> : null}
      {project ? <TaskAcceptance taskId={task.id} gates={gates} /> : (
        <p className="text-sm text-muted-foreground">The task’s project is no longer registered, so its checks cannot be verified here.</p>
      )}
    </div>
  );

  return (
    <>
      <PageHeader
        crumbs={project ? [{ href: '/projects', label: 'Projects' }, { href: `/projects/${project.id}`, label: project.name }] : [{ href: '/tasks', label: 'Tasks' }]}
        current={task.title}
        actions={<><StatusBadge status={task.status} /><ContextToggle controls="task-panel" /></>}
      />
      <div className="flex min-w-0 flex-1 flex-col xl:flex-row">
        <div className="flex min-w-0 flex-1 flex-col px-4 pt-6 lg:px-6">
          <div className="mx-auto grid w-full max-w-3xl flex-1 grid-cols-1 content-start gap-6">
            <header className="grid grid-cols-1 gap-1">
              <h1 className="text-xl font-semibold tracking-tight break-words">{task.title}</h1>
              <p className="text-xs text-muted-foreground">
                {project?.name ?? task.projectId} · {checkTally(task)} · <span className="whitespace-nowrap">updated {formatWhen(task.updatedAt)}</span>
              </p>
            </header>

            <PhaseStepper state={task.phase} stateTitle={phaseTitle(task.phase)} position={position + 1} total={ids.length} />

            <TaskDetails task={task} phaseOptions={phaseOptions}>
              <div className="grid grid-cols-1 gap-6">
                {task.description ? (
                  <p className="text-sm leading-relaxed whitespace-pre-wrap">{task.description}</p>
                ) : (
                  <p className="text-sm text-muted-foreground">No description recorded. Add the requirement, scope and constraints with Edit task.</p>
                )}

                <section aria-labelledby="checks-heading" className="grid grid-cols-1 gap-2">
                  <h2 id="checks-heading" className="text-sm font-semibold">Acceptance checks</h2>
                  {task.acceptanceChecks.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No acceptance checks yet.</p>
                  ) : (
                    <ul className="divide-y rounded-lg border">
                      {task.acceptanceChecks.map(check => (
                        <li key={check.id} className="flex items-start justify-between gap-3 px-3 py-2">
                          <span className="min-w-0 text-sm">{check.text}</span>
                          <CheckState state={check.state} />
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="text-xs text-muted-foreground">Recorded by you. A state here is not evidence that a check ran.</p>
                </section>
              </div>
            </TaskDetails>

            <SessionWorkspace
              task={task}
              sessions={taskSessions}
              templates={templates}
              providers={providers}
              initial={initial}
              resultSchema={RESULT_OUTPUT_SCHEMA}
              decisions={decisions}
            />
          </div>
        </div>

        <TaskInspector
          id="task-panel"
          panels={[
            { id: 'context', label: 'Context', content: context },
            { id: 'changes', label: 'Changes', content: <TaskChanges key={task.id} taskId={task.id} /> },
            { id: 'evidence', label: 'Evidence', content: evidencePanel },
            { id: 'handoff', label: 'Handoff', content: <TaskHandoff taskId={task.id} /> },
          ]}
        />
      </div>
    </>
  );
}
