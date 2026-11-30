import type { Metadata } from 'next';
import { DocsView, meta } from '@ax-harness/reference/views/docs';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

export const metadata: Metadata = { title: `${meta.title} · Engineering reference`, description: meta.description };

export default async function DocsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <DocsView base="/engineering" />;
}
