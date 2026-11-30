import Link from 'next/link';

export const REPOSITORY = 'https://github.com/Hen-Heang/ax-engineering-harness';

export function SiteHeader() {
  return (
    <header className="border-b">
      <div className="mx-auto flex h-13 max-w-[90rem] items-center justify-between gap-4 px-4 lg:px-5">
        <Link href="/" className="flex items-center gap-2 rounded-md font-semibold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span aria-hidden className="grid size-6 place-items-center rounded-md bg-primary text-[0.625rem] font-bold text-primary-foreground">AX</span>
          <span>Axweft</span>
        </Link>
        <nav aria-label="Site">
          <ul className="flex items-center gap-1 text-sm">
            <li>
              <Link href="/reference/" className="inline-flex h-9 items-center rounded-md px-3 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                Reference
              </Link>
            </li>
            <li>
              <a href={REPOSITORY} className="inline-flex h-9 items-center rounded-md px-3 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                GitHub
              </a>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
