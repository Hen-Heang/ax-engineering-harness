import type { Metadata } from 'next';
import { ProfilesView, meta } from '@ax-harness/reference/views/profiles';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

export const metadata: Metadata = { title: `${meta.title} · Engineering reference`, description: meta.description };

export default async function ProfilesPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <ProfilesView base="/engineering" />;
}
