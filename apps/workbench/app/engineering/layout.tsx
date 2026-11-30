import Link from 'next/link';
import type { ReactNode } from 'react';

const sections = [
  ['Overview', ''], ['Architecture', '/architecture'], ['Workflow reference', '/workflow'],
  ['Profiles', '/profiles'], ['Agents', '/agents'], ['Skills', '/skills'], ['MCP & tools', '/tools'],
  ['Policies', '/policies'], ['Quality gates', '/quality'], ['Evals', '/evals'], ['Example runs', '/runs'],
  ['Adoption', '/projects'], ['Config explorer', '/config'], ['Docs', '/docs'],
] as const;

export default function EngineeringLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-w-0">
      <nav aria-label="Engineering reference" className="flex flex-wrap gap-x-4 gap-y-2 border-b px-4 py-3 text-sm sm:px-6">
        {sections.map(([label, suffix]) => (
          <Link key={suffix} href={'/engineering' + suffix} className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">{label}</Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
