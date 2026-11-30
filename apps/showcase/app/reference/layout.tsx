import type { ReactNode } from 'react';
import { ReferenceHeader } from '@/components/reference-header';
import { ReferenceMenu } from '@/components/reference-menu';
import { ReferenceNav } from '@/components/reference-nav';

/** The engineering reference: its sections beside the page on wide screens, behind a menu on narrow ones. */
export default function ReferenceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <aside className="border-b px-3 py-2 lg:border-r lg:border-b-0 lg:py-6">
        <ReferenceMenu />
        <div className="sticky top-20 hidden lg:block"><ReferenceNav /></div>
      </aside>
      <div className="min-w-0">
        <ReferenceHeader />
        {children}
      </div>
    </div>
  );
}
