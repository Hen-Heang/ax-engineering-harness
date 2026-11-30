import { QualityView, meta } from '@ax-harness/reference/views/quality';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ title: `${meta.title} · Reference`, description: meta.description, path: '/reference/quality/' });

export default function Page() {
  return <QualityView base={REFERENCE_BASE} />;
}
