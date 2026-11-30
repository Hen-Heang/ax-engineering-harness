'use client';

import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { CurrentSectionLabel } from './reference-header';
import { ReferenceNav } from './reference-nav';

/** Below 1024 px: the reference sections behind a button naming the current one. Closes on navigation. */
export function ReferenceMenu() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [shownFor, setShownFor] = useState(pathname);
  if (shownFor !== pathname) {
    setShownFor(pathname);
    setOpen(false);
  }
  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="reference-menu"
        onClick={() => setOpen(value => !value)}
        className="flex h-11 w-full items-center justify-between gap-3 rounded-md px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 items-center gap-2"><span className="font-medium">Reference sections</span><span aria-hidden>·</span><CurrentSectionLabel /></span>
        <ChevronDown aria-hidden className={cn('size-4 shrink-0 text-muted-foreground motion-safe:transition-transform', open && 'rotate-180')} />
      </button>
      <div id="reference-menu" hidden={!open} className="pt-2"><ReferenceNav /></div>
    </div>
  );
}
