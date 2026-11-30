import { CopyButton } from './copy-button';

/** A shell snippet with a copy button. It may scroll sideways on a phone, so it can take focus. */
export function CommandBlock({ commands, label }: { commands: string; label: string }) {
  return (
    <div className="relative rounded-lg border bg-muted">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-1.5">
        <span className="font-mono text-xs text-muted-foreground">terminal</span>
        <CopyButton text={commands} label={`Copy: ${label}`} />
      </div>
      <pre tabIndex={0} role="region" aria-label={label} className="overflow-x-auto px-4 py-3 font-mono text-[0.8125rem] leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <code>{commands.split('\n').map((line, index) => (
          <span key={index} className="block"><span aria-hidden className="mr-3 text-muted-foreground select-none">$</span>{line}</span>
        ))}</code>
      </pre>
    </div>
  );
}
