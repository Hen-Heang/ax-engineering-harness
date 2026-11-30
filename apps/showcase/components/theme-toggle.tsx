'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { setTheme, useTheme, type ThemePreference } from './preferences';

const OPTIONS: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: 'system', label: 'System', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
];

/** Three buttons: follow the system, or keep light or dark. Icons only; each has a name. */
export function ThemeToggle({ className }: { className?: string }) {
  const theme = useTheme();
  return (
    <div role="group" aria-label="Theme" className={cn('flex rounded-md border p-0.5', className)}>
      {OPTIONS.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={theme === value}
          aria-label={label}
          title={label}
          onClick={() => setTheme(value)}
          className={cn(
            'grid size-8 place-items-center rounded-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
            theme === value ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon className="size-4" aria-hidden />
        </button>
      ))}
    </div>
  );
}
