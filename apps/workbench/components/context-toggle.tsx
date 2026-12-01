'use client';

import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { CONTEXT_KEY, setPreference, usePreference } from '@/components/shell/preferences';

/**
 * Opens and closes the task page's side panel from 1280 px up. Below that the panel
 * follows the conversation as part of the page, so there is nothing to toggle.
 */
export function ContextToggle({ controls }: { controls: string }) {
  const open = usePreference(CONTEXT_KEY) !== 'closed';

  function toggle() {
    const next = !open;
    setPreference(CONTEXT_KEY, next ? 'open' : 'closed');
    if (next) delete document.documentElement.dataset['context'];
    else document.documentElement.dataset['context'] = 'closed';
  }

  const label = open ? 'Hide task panel' : 'Show task panel';
  return (
    <button
      type="button"
      onClick={toggle}
      aria-expanded={open}
      aria-controls={controls}
      aria-label={label}
      title={label}
      className="hidden size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring xl:grid"
    >
      {open ? <PanelRightClose className="size-4" aria-hidden /> : <PanelRightOpen className="size-4" aria-hidden />}
    </button>
  );
}
