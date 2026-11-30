import type { ReactNode } from 'react';
import { ReferenceNav } from '@/components/reference-nav';

/** The engineering reference: its sections beside the page on wide screens, above it on narrow ones. */
export default function ReferenceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto grid max-w-[90rem] grid-cols-1 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="border-b px-3 py-3 lg:border-r lg:border-b-0 lg:py-6">
        <details className="group lg:hidden">
          <summary className="flex h-9 cursor-pointer list-none items-center justify-between rounded-md px-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Reference sections
            <span aria-hidden className="text-muted-foreground group-open:rotate-90 motion-safe:transition-transform">›</span>
          </summary>
          <div className="pt-2"><ReferenceNav /></div>
        </details>
        <div className="hidden lg:block"><ReferenceNav /></div>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
