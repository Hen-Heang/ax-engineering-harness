import type { Metadata } from 'next';
import { AgentsView, meta } from '@ax-harness/reference/views/agents';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

export const metadata: Metadata = { title: `${meta.title} · Engineering reference`, description: meta.description };

export default async function AgentsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <AgentsView base="/engineering" />;
}
