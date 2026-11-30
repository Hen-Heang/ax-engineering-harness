import type { Metadata } from 'next';
import { EvalsView, meta } from '@ax-harness/reference/views/evals';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

export const metadata: Metadata = { title: `${meta.title} · Engineering reference`, description: meta.description };

export default async function EvalsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <EvalsView base="/engineering" />;
}
