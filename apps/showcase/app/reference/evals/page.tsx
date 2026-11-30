import type { Metadata } from 'next';
import { EvalsView, meta } from '@ax-harness/reference/views/evals';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = { title: `${meta.title} · Reference`, description: meta.description };

export default function Page() {
  return <EvalsView base={REFERENCE_BASE} />;
}
