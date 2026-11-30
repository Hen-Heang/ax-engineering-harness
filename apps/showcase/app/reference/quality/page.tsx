import type { Metadata } from 'next';
import { QualityView, meta } from '@ax-harness/reference/views/quality';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = { title: `${meta.title} · Reference`, description: meta.description };

export default function Page() {
  return <QualityView base={REFERENCE_BASE} />;
}
