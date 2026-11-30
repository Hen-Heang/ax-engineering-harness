import type { Metadata } from 'next';
import { WorkflowView, meta } from '@ax-harness/reference/views/workflow';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

export const metadata: Metadata = { title: `${meta.title} · Engineering reference`, description: meta.description };

export default async function WorkflowPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <WorkflowView base="/engineering" />;
}
