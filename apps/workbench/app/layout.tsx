import type { Metadata } from 'next';
import type { CSSProperties, ReactNode } from 'react';
import { AppShell } from '@/components/shell/app-shell';
import { PRE_PAINT } from '@/components/shell/pre-paint';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Axweft', template: '%s · Axweft' },
  description: 'Your local AI engineering workspace, powered by AX Engineering Harness.',
  robots: { index: false, follow: false },
};

/*
 * Local fonts only: the workbench is local and should build and render without
 * reaching any network. Inter is used when it is installed, then the system UI font.
 * Korean falls back to the platform's Hangul face.
 */
const fonts = {
  '--font-sans': 'Inter, "Inter Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
  '--font-mono': 'ui-monospace, "Cascadia Code", "JetBrains Mono", "SF Mono", Consolas, "D2Coding", monospace',
} as CSSProperties;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="font-sans" style={fonts} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRE_PAINT }} />
      </head>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
