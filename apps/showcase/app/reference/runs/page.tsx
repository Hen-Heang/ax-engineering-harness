import type { Metadata } from 'next';
import { RunsView, meta } from '@ax-harness/reference/views/runs';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = { title: `${meta.title} · Reference`, description: meta.description };

export default function Page() {
  return <RunsView base={REFERENCE_BASE} />;
}
