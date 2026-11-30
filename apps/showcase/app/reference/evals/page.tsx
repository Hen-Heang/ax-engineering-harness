import { EvalsView, meta } from '@ax-harness/reference/views/evals';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ title: `${meta.title} · Reference`, description: meta.description, path: '/reference/evals/' });

export default function Page() {
  return <EvalsView base={REFERENCE_BASE} />;
}
