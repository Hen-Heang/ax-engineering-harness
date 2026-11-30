export function Denied({ reason }: { reason: string }) {
  return (
    <section className="max-w-prose space-y-2">
      <h1 className="text-lg font-semibold">The workbench is locked</h1>
      <p className="text-sm text-muted-foreground">{reason}</p>
    </section>
  );
}
