import type { Metadata } from 'next';
import { PoliciesView, meta } from '@ax-harness/reference/views/policies';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

export const metadata: Metadata = { title: `${meta.title} · Engineering reference`, description: meta.description };

export default async function PoliciesPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <PoliciesView base="/engineering" />;
}
