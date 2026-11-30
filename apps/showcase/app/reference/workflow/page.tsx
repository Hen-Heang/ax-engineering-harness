import { WorkflowView, meta } from '@ax-harness/reference/views/workflow';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ title: `${meta.title} · Reference`, description: meta.description, path: '/reference/workflow/' });

export default function Page() {
  return <WorkflowView base={REFERENCE_BASE} />;
}
