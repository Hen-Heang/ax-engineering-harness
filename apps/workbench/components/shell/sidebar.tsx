'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookText, Bot, CheckCheck, FileDiff, FolderGit2, House, Library, ListTodo, Plug, Settings, Waypoints, type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { ThemeToggle } from './theme-toggle';

interface Item {
  label: string;
  Icon: LucideIcon;
  /** Present only for screens that exist. Without one, the item is shown as planned. */
  href?: string;
  match?: (path: string) => boolean;
}

const GROUPS: { label: string; items: Item[] }[] = [
  {
    label: 'Workspace',
    items: [
      { label: 'Home', Icon: House, href: '/', match: path => path === '/' },
      { label: 'Tasks', Icon: ListTodo, href: '/tasks', match: path => path === '/tasks' || path.startsWith('/tasks/') },
      { label: 'Projects', Icon: FolderGit2, href: '/projects', match: path => path === '/projects' || path.startsWith('/projects/') },
      { label: 'AI Sessions', Icon: Bot, href: '/sessions', match: path => path === '/sessions' },
      { label: 'Prompt Library', Icon: BookText, href: '/prompts', match: path => path === '/prompts' },
      { label: 'Workflows', Icon: Waypoints },
    ],
  },
  {
    label: 'Reference',
    items: [
      { label: 'Engineering', Icon: Library, href: '/engineering', match: path => path === '/engineering' || path.startsWith('/engineering/') },
    ],
  },
  {
    label: 'Tools',
    items: [
      { label: 'Changes', Icon: FileDiff },
      { label: 'Verification', Icon: CheckCheck },
      { label: 'Connections', Icon: Plug },
      { label: 'Knowledge', Icon: Library },
    ],
  },
];

const FOOTER: Item = { label: 'Settings', Icon: Settings, href: '/settings', match: path => path === '/settings' };

function NavItem({ item, pathname }: { item: Item; pathname: string }) {
  const { label, Icon, href, match } = item;
  if (!href) {
    // A planned capability: plain text, not a link, not focusable, and hidden from the
    // icon rail where an icon alone would look clickable.
    return (
      <li className="flex h-8 items-center gap-2.5 rounded-md px-2 text-muted-foreground collapsed:hidden">
        <Icon className="size-4 shrink-0 opacity-50" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="text-[0.6875rem] italic">Planned</span>
      </li>
    );
  }
  const active = match ? match(pathname) : pathname === href;
  return (
    <li>
      <Link
        href={href}
        aria-current={active ? 'page' : undefined}
        title={label}
        className={cn(
          'relative flex h-8 items-center gap-2.5 rounded-md px-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring collapsed:justify-center collapsed:px-0',
          active
            ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground before:absolute before:inset-y-1.5 before:-left-2 before:w-0.5 before:rounded-full before:bg-sidebar-primary collapsed:before:-left-1.5'
            : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
        )}
      >
        <Icon className="size-4 shrink-0" aria-hidden />
        <span className="truncate collapsed:sr-only">{label}</span>
      </Link>
    </li>
  );
}

/**
 * Navigation shared by the desktop sidebar and the mobile sheet. Only implemented
 * screens are links; planned ones say so.
 */
export function SidebarNav() {
  const pathname = usePathname();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {GROUPS.map(group => (
          <div key={group.label} className="mb-4">
            <h2 className="mb-1 px-2 text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase collapsed:sr-only">{group.label}</h2>
            <ul className="grid grid-cols-1 gap-0.5">
              {group.items.map(item => <NavItem key={item.label} item={item} pathname={pathname} />)}
            </ul>
          </div>
        ))}
      </nav>
      <div className="grid grid-cols-1 gap-2 border-t border-sidebar-border px-3 py-3 collapsed:justify-items-center collapsed:px-0">
        <ul><NavItem item={FOOTER} pathname={pathname} /></ul>
        <ThemeToggle />
        <p className="px-2 text-[0.6875rem] text-muted-foreground collapsed:hidden">Local only · Experimental</p>
      </div>
    </div>
  );
}
