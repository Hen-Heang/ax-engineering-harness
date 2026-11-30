import type { Metadata } from 'next';
import { RunsView, meta } from '@ax-harness/reference/views/runs';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

export const metadata: Metadata = { title: `${meta.title} · Engineering reference`, description: meta.description };

export default async function RunsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <RunsView base="/engineering" />;
}
