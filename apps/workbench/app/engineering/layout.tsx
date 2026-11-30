import type { ReactNode } from 'react';
import { EngineeringHeader } from '@/components/shell/engineering-header';

/** The sidebar lists the engineering sections; the header names one and moves between its pages. */
export default function EngineeringLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-w-0">
      <EngineeringHeader />
      {children}
    </div>
  );
}
