'use client';

import { useId, useState, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';

/**
 * A secondary form behind one labelled button. Open by default when the screen is
 * empty, because then the form is the only useful thing on it.
 */
export function Disclosure({ label, title, defaultOpen = false, children }: { label: string; title: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="grid grid-cols-1 gap-3">
      <div>
        <Button variant={open ? 'ghost' : 'outline'} aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
          {open ? <X aria-hidden /> : <Plus aria-hidden />}
          {open ? 'Close' : label}
        </Button>
      </div>
      <section id={id} hidden={!open} aria-labelledby={`${id}-title`} className="max-w-xl rounded-lg border p-4">
        <h2 id={`${id}-title`} className="mb-3 text-sm font-semibold">{title}</h2>
        {children}
      </section>
    </div>
  );
}
