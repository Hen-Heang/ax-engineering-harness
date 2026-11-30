import type { Metadata } from 'next';
import { AgentsView, meta } from '@ax-harness/reference/views/agents';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = { title: `${meta.title} · Reference`, description: meta.description };

export default function Page() {
  return <AgentsView base={REFERENCE_BASE} />;
}
