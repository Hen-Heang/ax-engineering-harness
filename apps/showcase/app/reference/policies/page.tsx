import type { Metadata } from 'next';
import { PoliciesView, meta } from '@ax-harness/reference/views/policies';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = { title: `${meta.title} · Reference`, description: meta.description };

export default function Page() {
  return <PoliciesView base={REFERENCE_BASE} />;
}
