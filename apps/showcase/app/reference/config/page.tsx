import { ConfigView, meta } from '@ax-harness/reference/views/config';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ title: `${meta.title} · Reference`, description: meta.description, path: '/reference/config/' });

export default function Page() {
  return <ConfigView base={REFERENCE_BASE} />;
}
