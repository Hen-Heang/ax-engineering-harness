import { RunsView, meta } from '@ax-harness/reference/views/runs';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ title: `${meta.title} · Reference`, description: meta.description, path: '/reference/runs/' });

export default function Page() {
  return <RunsView base={REFERENCE_BASE} />;
}
