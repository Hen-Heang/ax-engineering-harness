import { useSyncExternalStore } from 'react';

/*
 * Unsent text in a composer, kept per session so switching sessions or panels, or
 * reloading, does not lose it. It lives in sessionStorage: this browser tab only,
 * never a record, never sent anywhere. When storage is blocked it lasts for this page
 * view. Sending clears it.
 */

const PREFIX = 'ax-workbench-draft:';
const memory = new Map<string, string>();
const listeners = new Set<() => void>();
/** Drafts are notes, not documents; a pasted reply is the largest expected. */
const MAX_DRAFT = 256 * 1024;

function read(key: string): string {
  try {
    const stored = window.sessionStorage.getItem(PREFIX + key);
    if (stored !== null) return stored;
  } catch {
    // Storage blocked: fall back to memory.
  }
  return memory.get(key) ?? '';
}

export function setDraft(key: string, value: string): void {
  const text = value.length > MAX_DRAFT ? value.slice(0, MAX_DRAFT) : value;
  if (text) memory.set(key, text);
  else memory.delete(key);
  try {
    if (text) window.sessionStorage.setItem(PREFIX + key, text);
    else window.sessionStorage.removeItem(PREFIX + key);
  } catch {
    // Kept in memory only.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The draft for `key` and a setter; empty during server rendering. */
export function useDraft(key: string): [string, (value: string) => void] {
  const value = useSyncExternalStore(subscribe, () => read(key), () => '');
  return [value, (next: string) => setDraft(key, next)];
}
