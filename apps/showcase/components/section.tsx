import type { ReactNode } from 'react';
import { cn } from '@ax-harness/reference/lib/utils';

/** A page section with an eyebrow, a heading and an optional lead paragraph. */
export function Section({ id, eyebrow, title, lead, children, className }: {
  id: string; eyebrow?: string; title: string; lead?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn('scroll-mt-20 border-t py-14 sm:py-20', className)}>
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 lg:px-6">
        <header className="flex max-w-2xl flex-col gap-2">
          {eyebrow ? <p className="text-xs font-medium tracking-wide text-primary uppercase">{eyebrow}</p> : null}
          <h2 id={`${id}-title`} className="text-xl font-semibold tracking-tight text-balance sm:text-2xl">{title}</h2>
          {lead ? <p className="text-[0.9375rem] text-muted-foreground text-pretty">{lead}</p> : null}
        </header>
        {children}
      </div>
    </section>
  );
}

/** The top of an inner page: its one h1 and a lead. */
export function PageIntro({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
  return (
    <header className="mx-auto flex max-w-6xl flex-col gap-3 px-4 pt-12 pb-10 sm:pt-16 lg:px-6">
      <p className="text-xs font-medium tracking-wide text-primary uppercase">{eyebrow}</p>
      <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">{title}</h1>
      <div className="max-w-2xl text-[0.9375rem] text-muted-foreground text-pretty">{children}</div>
    </header>
  );
}
