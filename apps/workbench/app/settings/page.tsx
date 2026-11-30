import type { Metadata } from 'next';
import { Denied } from '@/components/denied';
import { PageBody, PageHeader } from '@/components/page';
import { ProviderSettings } from '@/components/provider-settings';
import { pageAccess, store } from '@/lib/server/context';
import { providerStatus } from '@/lib/server/workspace';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  const status = await providerStatus();
  return (
    <>
      <PageHeader current="Settings" />
      <PageBody className="grid max-w-3xl grid-cols-1 gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">Records are kept in <span className="break-all font-mono text-xs">{store().home}</span>, outside every repository.</p>
      </div>
      <ProviderSettings status={status} />
      </PageBody>
    </>
  );
}
