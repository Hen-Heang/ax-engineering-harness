import { SkillsView, meta } from '@ax-harness/reference/views/skills';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ title: `${meta.title} · Reference`, description: meta.description, path: '/reference/skills/' });

export default function Page() {
  return <SkillsView base={REFERENCE_BASE} />;
}
