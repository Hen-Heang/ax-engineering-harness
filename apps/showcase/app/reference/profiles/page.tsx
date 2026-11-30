import type { Metadata } from 'next';
import { ProfilesView, meta } from '@ax-harness/reference/views/profiles';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = { title: `${meta.title} · Reference`, description: meta.description };

export default function Page() {
  return <ProfilesView base={REFERENCE_BASE} />;
}
