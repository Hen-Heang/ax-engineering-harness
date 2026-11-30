import type { Metadata } from 'next';
import { ConfigView, meta } from '@ax-harness/reference/views/config';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

export const metadata: Metadata = { title: `${meta.title} · Engineering reference`, description: meta.description };

export default async function ConfigPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <ConfigView base="/engineering" />;
}
