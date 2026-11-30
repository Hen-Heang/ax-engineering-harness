import { AdoptionView, meta } from '@ax-harness/reference/views/adoption';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ title: `${meta.title} · Reference`, description: meta.description, path: '/reference/adoption/' });

export default function Page() {
  return <AdoptionView base={REFERENCE_BASE} />;
}
