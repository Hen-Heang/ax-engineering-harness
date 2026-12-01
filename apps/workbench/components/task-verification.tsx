import { qualityFreshness, readQualityRun, verificationPlan } from '@/lib/server/verification';
import { store } from '@/lib/server/context';
import { AttachQualityRun } from './attach-quality-run';

export async function TaskVerification({ root, taskId }: { root: string; taskId: string }) {
  const records = store();
  const [plan, link] = await Promise.all([verificationPlan(root, records.home), records.getQualityLink(taskId)]);
  const linked = link && link !== 'unreadable' ? await readQualityRun(root, records.home, link.runId) : null;
  const run = linked && link && link !== 'unreadable' && linked.digest === link.digest ? linked.record : null;
  const freshness = run ? await qualityFreshness(root, run.repository) : null;

  return (
    <section aria-labelledby="task-verification-heading" className="min-w-0 space-y-3 border-t pt-6">
      <h2 id="task-verification-heading" className="text-sm font-semibold">Verification</h2>
      {!plan.ok ? (
        <p className="text-sm text-muted-foreground">Unavailable. {plan.message}</p>
      ) : plan.gates.length === 0 ? (
        <p className="text-sm text-muted-foreground">No applicable quality gates.</p>
      ) : (
        <>
          <p className="break-all text-sm text-muted-foreground">Working directory: {plan.root}</p>
          <ul className="space-y-3">
            {plan.gates.map(({ stage, readiness, command, commandSource }) => (
              <li key={stage.id} className="space-y-1 text-sm">
                <p><strong>{stage.title}</strong> · {readiness === 'unavailable' ? 'Unavailable' : 'Unrun in Workbench'}</p>
                {command ? (
                  <p className="break-all"><code>{command}</code> <span className="text-muted-foreground">({commandSource})</span></p>
                ) : (
                  <p className="text-muted-foreground">{readiness === 'manual' ? 'Manual review' : 'No command configured'}</p>
                )}
              </li>
            ))}
          </ul>
          {plan.gates.some(gate => gate.readiness === 'ready') && (
            <p className="text-sm text-muted-foreground">
              In the project folder, use <code>ax quality</code> to preview the current plan.
              After reviewing it, use <code>ax quality --execute</code> to run the configured checks in your terminal.
            </p>
          )}
        </>
      )}
      {run ? (
        <div className="space-y-2 text-sm">
          <h3 className="font-semibold">Attached CLI result</h3>
          <p className="break-all">{run.id} · {run.finalStatus} · {freshness === 'current' ? 'Matches clean checkout' : freshness === 'stale' ? 'Stale: checkout has changed or cannot be verified' : 'Historical: no clean commit recorded'}</p>
          <p className="break-all text-muted-foreground">{run.startedAt} → {run.finishedAt}{run.repository && ` · ${run.repository.commit}`}</p>
          <ul className="space-y-1">
            {run.gates.map((gate, i) => (
              <li key={`${gate.stage}-${i}`} className="break-all">
                {gate.title} · {gate.outcome}
                {gate.execution?.exitCode != null && ` · exit ${gate.execution.exitCode}`}
                {gate.execution && ` · ${gate.execution.durationMs} ms`}
                {gate.reason && ` · ${gate.reason}`}
              </li>
            ))}
          </ul>
        </div>
      ) : link && <p className="text-sm">The attached run is unavailable or has changed since attachment.</p>}
      <AttachQualityRun taskId={taskId} />
    </section>
  );
}
