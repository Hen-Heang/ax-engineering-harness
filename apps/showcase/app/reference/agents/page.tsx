import { AgentsView, meta } from '@ax-harness/reference/views/agents';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ title: `${meta.title} · Reference`, description: meta.description, path: '/reference/agents/' });

export default function Page() {
  return <AgentsView base={REFERENCE_BASE} />;
}
