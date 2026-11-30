import { DocsView, meta } from '@ax-harness/reference/views/docs';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ title: `${meta.title} · Reference`, description: meta.description, path: '/reference/docs/' });

export default function Page() {
  return <DocsView base={REFERENCE_BASE} />;
}
