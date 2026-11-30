import type { Metadata } from 'next';
import { AdoptionView, meta } from '@ax-harness/reference/views/adoption';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = { title: `${meta.title} · Reference`, description: meta.description };

export default function Page() {
  return <AdoptionView base={REFERENCE_BASE} />;
}
