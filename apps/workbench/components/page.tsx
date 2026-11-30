import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';

export interface Crumb {
  href: string;
  label: string;
}

/**
 * The 52 px bar at the top of every screen: where you are, and at most a couple of
 * actions. It is not sticky, so it can never cover a focused control.
 */
export function PageHeader({ crumbs = [], current, actions }: { crumbs?: Crumb[]; current: ReactNode; actions?: ReactNode }) {
  return (
    // With nothing but the page name, the bar would only repeat the heading under the phone's app bar.
    <div className={cn('flex min-h-13 shrink-0 items-center gap-3 border-b px-4 py-2 lg:px-6', crumbs.length === 0 && !actions && 'hidden sm:flex')}>
      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center gap-1 text-sm">
          {/* On a phone only the parent is shown: the page's own heading already names the current item. */}
          {crumbs.map((crumb, index) => (
            <li key={crumb.href} className={cn('min-w-0 shrink items-center gap-1', index === crumbs.length - 1 ? 'flex' : 'hidden sm:flex')}>
              <Link href={crumb.href} className="truncate rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                {crumb.label}
              </Link>
              <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground', index === crumbs.length - 1 && 'hidden sm:block')} aria-hidden />
            </li>
          ))}
          <li aria-current="page" className={cn('min-w-0 truncate font-medium', crumbs.length > 0 && 'hidden sm:block')}>{current}</li>
        </ol>
      </nav>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function PageBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('w-full px-4 py-6 lg:px-6', className)}>{children}</div>;
}

export function PageTitle({ children, description }: { children: ReactNode; description?: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-1">
      <h1 className="text-xl font-semibold tracking-tight">{children}</h1>
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
    </div>
  );
}

/** A titled region inside a page. One heading level, no card chrome. */
export function Section({ title, id, actions, children, className }: { title: string; id: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={cn('grid grid-cols-1 gap-2', className)}>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 id={id} className="text-sm font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="grid grid-cols-1 justify-items-start gap-2 rounded-lg border border-dashed px-4 py-6">
      <p className="font-medium">{title}</p>
      {children ? <div className="text-sm text-muted-foreground">{children}</div> : null}
    </div>
  );
}
