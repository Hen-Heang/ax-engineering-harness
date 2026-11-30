import type { Metadata } from 'next';
import { SkillsView, meta } from '@ax-harness/reference/views/skills';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

export const metadata: Metadata = { title: `${meta.title} · Engineering reference`, description: meta.description };

export default async function SkillsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <SkillsView base="/engineering" />;
}
