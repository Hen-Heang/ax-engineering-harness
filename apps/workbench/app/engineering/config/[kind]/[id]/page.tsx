import type { Metadata } from 'next';
import { ConfigEntryView, configEntryMeta } from '@ax-harness/reference/views/config-entry';
import { Denied } from '@/components/denied';
import { pageAccess } from '@/lib/server/context';

interface Params {
  params: Promise<{ kind: string; id: string }>;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { kind, id } = await params;
  const meta = configEntryMeta(kind, id);
  if (!meta) return { title: 'Not found · Engineering reference' };
  return { title: `${meta.title} · Config explorer`, description: meta.description };
}

export default async function ConfigEntryPage({ params }: Params) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;
  const { kind, id } = await params;
  return <ConfigEntryView base="/engineering" kind={kind} id={id} />;
}
