import type { Metadata } from 'next';
import { DocsView, meta } from '@ax-harness/reference/views/docs';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = { title: `${meta.title} · Reference`, description: meta.description };

export default function Page() {
  return <DocsView base={REFERENCE_BASE} />;
}
