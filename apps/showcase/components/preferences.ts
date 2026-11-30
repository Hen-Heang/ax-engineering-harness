import { useSyncExternalStore } from 'react';
import { THEME_KEY } from './theme-script';

/**
 * The theme preference: system, light or dark. A per-browser convenience in
 * localStorage, never a record. Every access tolerates storage being unavailable (the
 * choice then lasts for this page view), and the page renders correctly without it.
 * The layout applies the stored choice before first paint (theme-script.ts).
 */
export { THEME_KEY };


export type ThemePreference = 'system' | 'light' | 'dark';

const listeners = new Set<() => void>();
let memory: string | null = null;

function read(): ThemePreference {
  let stored: string | null = memory;
  try {
    stored = window.localStorage.getItem(THEME_KEY) ?? memory;
  } catch {
    // Storage blocked: this page view's memory only.
  }
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

export function setTheme(value: ThemePreference): void {
  memory = value;
  try {
    if (value === 'system') window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, value);
  } catch {
    // Kept in memory only.
  }
  const root = document.documentElement;
  if (value === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', value);
  const dark = value === 'dark' || (value === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.classList.toggle('dark', dark);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The chosen preference, or null while rendering on the server. */
export function useTheme(): ThemePreference | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
