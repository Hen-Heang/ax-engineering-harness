import type { Metadata } from 'next';
import { ArchitectureView, meta } from '@ax-harness/reference/views/architecture';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = { title: `${meta.title} · Reference`, description: meta.description };

export default function Page() {
  return <ArchitectureView base={REFERENCE_BASE} />;
}
