import { ProfilesView, meta } from '@ax-harness/reference/views/profiles';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata({ title: `${meta.title} · Reference`, description: meta.description, path: '/reference/profiles/' });

export default function Page() {
  return <ProfilesView base={REFERENCE_BASE} />;
}
