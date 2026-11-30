import type { Metadata } from 'next';
import { WorkflowView, meta } from '@ax-harness/reference/views/workflow';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = { title: `${meta.title} · Reference`, description: meta.description };

export default function Page() {
  return <WorkflowView base={REFERENCE_BASE} />;
}
