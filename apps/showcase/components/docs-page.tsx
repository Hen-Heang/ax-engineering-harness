import Link from 'next/link';
import type { ReactNode } from 'react';

const sections = [
  { title: 'Getting Started', items: [{ href: '/getting-started/', label: 'Install AX Harness' }] },
  { title: 'Workflows', items: [{ href: '/getting-started/daily-git/', label: 'Daily Git workflow' }] },
  { title: 'Examples', items: [{ href: '/getting-started/daily-git/#spring-example', label: 'Spring Boot and MyBatis' }] },
  { title: 'Reference', items: [{ href: '/getting-started/commands/', label: 'CLI commands' }, { href: '/reference/', label: 'Engineering reference' }] },
];

const navLink = 'block rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-[current=page]:bg-secondary aria-[current=page]:font-semibold aria-[current=page]:text-foreground';

function DocsNav({ current }: { current: string }) {
  return (
    <nav aria-label="Documentation" className="space-y-5">
      {sections.map(section => (
        <div key={section.title}>
          <p className="px-3 pb-1 text-xs font-semibold text-foreground">{section.title}</p>
          <ul>{section.items.map(item => (
            <li key={item.href}><Link href={item.href} aria-current={current === item.href ? 'page' : undefined} className={navLink}>{item.label}</Link></li>
          ))}</ul>
        </div>
      ))}
    </nav>
  );
}

export function DocsPage({ current, title, summary, sections, children }: {
  current: string;
  title: string;
  summary: string;
  sections: readonly (readonly [string, string])[];
  children: ReactNode;
}) {
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-6 md:grid-cols-[11rem_minmax(0,1fr)] md:px-6 md:py-10 xl:grid-cols-[11rem_minmax(0,1fr)_11rem]">
      <details key={current} className="rounded-lg border bg-card md:hidden">
        <summary className="cursor-pointer rounded-lg px-4 py-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">Documentation menu</summary>
        <div className="border-t p-3"><DocsNav current={current} /></div>
      </details>
      <aside className="hidden md:block">
        <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto border-r pr-3"><DocsNav current={current} /></div>
      </aside>
      <article className="docs-article mx-auto w-full min-w-0 max-w-[43rem]">
        <header className="border-b pb-7">
          <p className="mb-3 font-mono text-xs font-semibold tracking-wide text-muted-foreground">AX Engineering Harness / Docs</p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
          <p className="mt-4 text-lg text-muted-foreground">{summary}</p>
        </header>
        {children}
      </article>
      {sections.length > 0 && (
        <aside className="hidden xl:block">
          <nav aria-label="On this page" className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto border-l pl-2">
            <p className="px-3 pb-1 text-xs font-semibold">On this page</p>
            <ul>{sections.map(([id, label]) => <li key={id}><a className={navLink} href={`#${id}`}>{label}</a></li>)}</ul>
          </nav>
        </aside>
      )}
    </div>
  );
}
