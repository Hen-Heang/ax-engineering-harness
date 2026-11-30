import { OverviewView } from '@ax-harness/reference/views/overview';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

export default async function OverviewPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  return <OverviewView base="/engineering" />;
}
