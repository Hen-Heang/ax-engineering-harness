import type { Metadata } from 'next';
import { ConfigView, meta } from '@ax-harness/reference/views/config';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = { title: `${meta.title} · Reference`, description: meta.description };

export default function Page() {
  return <ConfigView base={REFERENCE_BASE} />;
}
