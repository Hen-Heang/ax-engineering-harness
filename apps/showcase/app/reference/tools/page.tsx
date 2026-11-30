import { ToolsView, meta } from '@ax-harness/reference/views/tools';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ title: `${meta.title} · Reference`, description: meta.description, path: '/reference/tools/' });

export default function Page() {
  return <ToolsView base={REFERENCE_BASE} />;
}
