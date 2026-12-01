import { CONTEXT_KEY, INSPECTOR_TAB_KEY, setPreference } from '@/components/shell/preferences';

/**
 * Opens the task panel on one of its tabs (context, changes, evidence, handoff) and
 * moves focus to the tab, so a card's action lands the person where they act.
 */
export function openInspectorTab(tab: 'context' | 'changes' | 'evidence' | 'handoff') {
  setPreference(INSPECTOR_TAB_KEY, tab);
  setPreference(CONTEXT_KEY, 'open');
  delete document.documentElement.dataset['context'];
  const panel = document.getElementById('task-panel');
  panel?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  // Let the tab render, then put focus on it.
  window.setTimeout(() => panel?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus(), 50);
}
