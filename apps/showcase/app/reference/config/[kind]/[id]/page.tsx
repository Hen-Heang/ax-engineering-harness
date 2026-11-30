import type { Metadata } from 'next';
import { ConfigEntryView, configEntryMeta, configEntryParams } from '@ax-harness/reference/views/config-entry';
import { REFERENCE_BASE } from '@/components/reference-base';
import { pageMetadata } from '@/lib/metadata';

interface Params {
  params: Promise<{ kind: string; id: string }>;
}

/* A static export must know every page in advance; anything else is not found. */
export const dynamicParams = false;

export function generateStaticParams() {
  return configEntryParams();
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { kind, id } = await params;
  const meta = configEntryMeta(kind, id);
  return meta
    ? pageMetadata({ title: `${meta.title} · Config explorer`, description: meta.description, path: `/reference/config/${kind}/${id}/` })
    : { title: 'Not found' };
}

export default async function ConfigEntryPage({ params }: Params) {
  const { kind, id } = await params;
  return <ConfigEntryView base={REFERENCE_BASE} kind={kind} id={id} />;
}
