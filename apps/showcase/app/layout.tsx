import type { Metadata } from 'next';
import type { CSSProperties, ReactNode } from 'react';
import { SiteHeader } from '@/components/site-header';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://ax-engineering-harness.henheang.site'),
  title: { default: 'Axweft — AX Engineering Harness', template: '%s · Axweft' },
  description: 'Axweft is a local AI engineering workspace built on the AX Engineering Harness. This static site describes it; nothing here runs.',
};

/* System fonts only, so the page renders without fetching anything. */
const fonts = {
  '--font-sans': 'Inter, "Inter Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
  '--font-mono': 'ui-monospace, "Cascadia Code", "JetBrains Mono", "SF Mono", Consolas, "D2Coding", monospace',
} as CSSProperties;

/* Follow the system colour scheme before first paint; there is no stored preference. */
const SCHEME = `(function(){var m=window.matchMedia('(prefers-color-scheme: dark)');function s(){document.documentElement.classList.toggle('dark',m.matches)}s();m.addEventListener('change',s)})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="font-sans" style={fonts} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCHEME }} />
      </head>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main" tabIndex={-1} className="outline-none">{children}</main>
        <footer className="border-t px-4 py-6 text-xs text-muted-foreground lg:px-6">
          <div className="mx-auto flex max-w-[90rem] flex-wrap items-center justify-between gap-2">
            <p>Static showcase. Nothing on this site runs a command, reads a record or calls an AI.</p>
            <p>Experimental · learning project · MIT</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
