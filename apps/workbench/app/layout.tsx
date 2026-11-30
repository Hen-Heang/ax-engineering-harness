import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: 'AX Workbench',
  description: 'Local task workspace for the AX Engineering Harness.',
  robots: { index: false, follow: false },
};

/** Same pre-paint colour-scheme switch as the console; harmless if it never runs. */
const applyColorScheme = `try{if(matchMedia('(prefers-color-scheme: dark)').matches){document.documentElement.classList.add('dark')}}catch(e){}`;

/*
 * A system font stack rather than a downloaded web font: the workbench is local and
 * should build and render without reaching any network.
 */
const fontStack = { '--font-sans': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' } as React.CSSProperties;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="font-sans" style={fontStack} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: applyColorScheme }} />
      </head>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <header className="border-b">
          <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3">
            <Link href="/" className="rounded-sm font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
              AX Workbench
            </Link>
            <span className="rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground">Local · Experimental</span>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
