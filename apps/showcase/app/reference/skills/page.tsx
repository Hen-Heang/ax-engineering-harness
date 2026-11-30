import type { Metadata } from 'next';
import { SkillsView, meta } from '@ax-harness/reference/views/skills';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = { title: `${meta.title} · Reference`, description: meta.description };

export default function Page() {
  return <SkillsView base={REFERENCE_BASE} />;
}
