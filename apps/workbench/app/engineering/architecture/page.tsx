import type { Metadata } from 'next';
import { ArchitectureView, meta } from '@ax-harness/reference/views/architecture';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

export const metadata: Metadata = { title: `${meta.title} · Engineering reference`, description: meta.description };

export default async function ArchitecturePage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <ArchitectureView base="/engineering" />;
}
