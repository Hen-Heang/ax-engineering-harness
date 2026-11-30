import type { Metadata } from 'next';
import { AdoptionView, meta } from '@ax-harness/reference/views/adoption';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

export const metadata: Metadata = { title: `${meta.title} · Engineering reference`, description: meta.description };

export default async function ProjectsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <AdoptionView base="/engineering" />;
}
