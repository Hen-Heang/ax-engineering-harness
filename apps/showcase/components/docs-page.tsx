import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { DocsOutline } from './docs-outline';

const sections = [
  { title: 'Getting Started', items: [
    { href: '/getting-started/', label: 'Install AX Harness' },
    { href: '/getting-started/adopt/', label: 'Adopt an existing project' },
  ] },
  { title: 'Workflows', items: [
    { href: '/getting-started/daily-git/', label: 'Daily Git workflow' },
    { href: '/getting-started/own-decisions/', label: 'Keep the decisions' },
    { href: '/getting-started/task-brief/', label: 'Write a task brief' },
    { href: '/getting-started/review/', label: 'Review an AI change' },
  ] },
  { title: 'Examples', items: [
    { href: '/getting-started/daily-git/#spring-example', label: 'Spring Boot and MyBatis' },
    { href: '/getting-started/trace-feature/', label: 'Trace a feature' },
  ] },
  { title: 'Reference', items: [
    { href: '/getting-started/commands/', label: 'CLI commands' },
    { href: '/reference/workflow/', label: 'Lifecycle' },
    { href: '/reference/policies/', label: 'Policies' },
    { href: '/reference/quality/', label: 'Quality gates' },
    { href: '/reference/', label: 'Engineering reference' },
  ] },
];


/** The docs pages in reading order, for the previous and next links: anchors and reference pages are left out. */
const PAGES = sections.flatMap(section => section.items).filter(item => item.href.startsWith('/getting-started/') && !item.href.includes('#'));

function Pager({ current }: { current: string }) {
  const index = PAGES.findIndex(item => item.href === current);
  if (index < 0) return null;
  const previous = PAGES[index - 1];
  const next = PAGES[index + 1];
  const card = 'group flex min-w-0 flex-col gap-1 rounded-lg border p-4 text-sm outline-none transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring';
  return (
    <nav aria-label="Previous and next pages" className="mt-6 grid grid-cols-1 gap-3 border-t pt-8 sm:grid-cols-2">
      {previous ? (
        <Link href={previous.href} className={card}>
          <span className="flex items-center gap-1 text-xs text-muted-foreground"><ChevronLeft className="size-3.5" aria-hidden />Previous</span>
          <span className="font-medium group-hover:text-accent-foreground">{previous.label}</span>
        </Link>
      ) : <span aria-hidden />}
      {next ? (
        <Link href={next.href} className={card + ' sm:items-end sm:text-right'}>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">Next<ChevronRight className="size-3.5" aria-hidden /></span>
          <span className="font-medium group-hover:text-accent-foreground">{next.label}</span>
        </Link>
      ) : null}
    </nav>
  );
}

const navLink = [
  'relative block rounded-md py-1.5 pr-2 pl-3 text-sm text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
  'aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-accent-foreground',
  'aria-[current=page]:before:absolute aria-[current=page]:before:inset-y-1.5 aria-[current=page]:before:left-0 aria-[current=page]:before:w-0.5 aria-[current=page]:before:rounded-full aria-[current=page]:before:bg-primary',
].join(' ');

function DocsNav({ current }: { current: string }) {
  return (
    <nav aria-label="Documentation" className="space-y-6">
      {sections.map(section => (
        <div key={section.title}>
          <p className="pb-1.5 pl-3 text-xs font-semibold tracking-wide text-foreground uppercase">{section.title}</p>
          <ul className="space-y-0.5">{section.items.map(item => (
            <li key={item.href}><Link href={item.href} aria-current={current === item.href ? 'page' : undefined} className={navLink}>{item.label}</Link></li>
          ))}</ul>
        </div>
      ))}
    </nav>
  );
}

/** The sidebar group a page belongs to, for the breadcrumb and the mobile menu. */
function groupOf(current: string) {
  return sections.find(section => section.items.some(item => item.href === current));
}

export function DocsPage({ current, title, summary, sections: outline, children }: {
  current: string;
  title: string;
  summary: string;
  sections: readonly (readonly [string, string])[];
  children: ReactNode;
}) {
  const group = groupOf(current);
  const page = group?.items.find(item => item.href === current);
  return (
    <div className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-6 md:grid-cols-[13rem_minmax(0,1fr)] md:gap-10 md:px-6 md:py-10 xl:grid-cols-[13rem_minmax(0,1fr)_12rem]">
      <details key={current} className="group rounded-lg border bg-card md:hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-center gap-2">
            <span className="font-medium">Documentation menu</span>
            {page ? <span className="truncate text-muted-foreground" aria-hidden>· {page.label}</span> : null}
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground motion-safe:transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="border-t p-3"><DocsNav current={current} /></div>
      </details>
      <aside className="hidden md:block">
        <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto pr-1 pb-6"><DocsNav current={current} /></div>
      </aside>
      <article className="docs-article mx-auto w-full min-w-0 max-w-[44rem]">
        <header className="pb-4">
          <p className="mb-4 flex flex-wrap items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <span>Docs</span>
            {group ? <><ChevronRight className="size-3" aria-hidden /><span className="text-primary">{group.title}</span></> : null}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{title}</h1>
          <p className="mt-4 text-lg leading-8 text-muted-foreground text-pretty">{summary}</p>
        </header>
        {children}
        <Pager current={current} />
      </article>
      {outline.length > 0 && (
        <aside className="hidden xl:block"><DocsOutline sections={outline} /></aside>
      )}
    </div>
  );
}
