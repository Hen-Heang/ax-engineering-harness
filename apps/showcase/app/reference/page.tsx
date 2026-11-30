import type { Metadata } from 'next';
import { OverviewView } from '@ax-harness/reference/views/overview';
import { REFERENCE_BASE } from '@/components/reference-base';

export const metadata: Metadata = {
  title: 'Engineering reference',
  description: 'The AX Engineering Harness definitions behind Axweft, rendered read-only from an allowlisted catalog.',
};

export default function Page() {
  return <OverviewView base={REFERENCE_BASE} />;
}
