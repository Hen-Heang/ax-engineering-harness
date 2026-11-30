import { ArchitectureView, meta } from '@ax-harness/reference/views/architecture';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ title: `${meta.title} · Reference`, description: meta.description, path: '/reference/architecture/' });

export default function Page() {
  return <ArchitectureView base={REFERENCE_BASE} />;
}
