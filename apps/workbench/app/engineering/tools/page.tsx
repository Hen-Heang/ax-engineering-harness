import type { Metadata } from 'next';
import { ToolsView, meta } from '@ax-harness/reference/views/tools';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

export const metadata: Metadata = { title: `${meta.title} · Engineering reference`, description: meta.description };

export default async function ToolsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <ToolsView base="/engineering" />;
}
