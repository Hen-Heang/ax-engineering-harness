import { verificationPlan } from '@/lib/server/verification';

export async function TaskVerification({ root, dataHome }: { root: string; dataHome: string }) {
  const plan = await verificationPlan(root, dataHome);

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
    </section>
  );
}
