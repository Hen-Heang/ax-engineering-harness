import { PoliciesView, meta } from '@ax-harness/reference/views/policies';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ title: `${meta.title} · Reference`, description: meta.description, path: '/reference/policies/' });

export default function Page() {
  return <PoliciesView base={REFERENCE_BASE} />;
}
