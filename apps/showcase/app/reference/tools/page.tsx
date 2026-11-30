import type { Metadata } from 'next';
import { ToolsView, meta } from '@ax-harness/reference/views/tools';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = { title: `${meta.title} · Reference`, description: meta.description };

export default function Page() {
  return <ToolsView base={REFERENCE_BASE} />;
}
