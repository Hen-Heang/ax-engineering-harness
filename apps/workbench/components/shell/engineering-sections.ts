import {
  BookOpen, Compass, FileCode2, Gauge, Layers, Network, PackagePlus, ScrollText, ShieldCheck, UsersRound,
  type LucideIcon,
} from 'lucide-react';

/**
 * The read-only engineering reference, grouped into the sections the sidebar lists.
 * A section with more than one page also gets a row of tabs above its pages, so the
 * sidebar stays short while every reference view remains one click away.
 */
export interface EngineeringPage {
  label: string;
  href: string;
}

export interface EngineeringSection {
  label: string;
  Icon: LucideIcon;
  pages: readonly EngineeringPage[];
}

export const ENGINEERING_ROOT = '/engineering';

export const ENGINEERING_SECTIONS: readonly EngineeringSection[] = [
  { label: 'Overview', Icon: Compass, pages: [{ label: 'Overview', href: '/engineering' }] },
  {
    label: 'Architecture',
    Icon: Network,
    pages: [
      { label: 'Architecture', href: '/engineering/architecture' },
      { label: 'Workflow', href: '/engineering/workflow' },
    ],
  },
  { label: 'Agents', Icon: UsersRound, pages: [{ label: 'Agents', href: '/engineering/agents' }] },
  { label: 'Skills', Icon: ScrollText, pages: [{ label: 'Skills', href: '/engineering/skills' }] },
  { label: 'Profiles', Icon: Layers, pages: [{ label: 'Profiles', href: '/engineering/profiles' }] },
  {
    label: 'Policies & Tools',
    Icon: ShieldCheck,
    pages: [
      { label: 'Policies', href: '/engineering/policies' },
      { label: 'MCP & tools', href: '/engineering/tools' },
    ],
  },
  {
    label: 'Quality',
    Icon: Gauge,
    pages: [
      { label: 'Quality gates', href: '/engineering/quality' },
      { label: 'Evals', href: '/engineering/evals' },
      { label: 'Example runs', href: '/engineering/runs' },
    ],
  },
  { label: 'Adoption', Icon: PackagePlus, pages: [{ label: 'Adoption', href: '/engineering/adoption' }] },
  { label: 'Configuration', Icon: FileCode2, pages: [{ label: 'Config explorer', href: '/engineering/config' }] },
  { label: 'Docs', Icon: BookOpen, pages: [{ label: 'Docs', href: '/engineering/docs' }] },
];

/** True when the path is this page or, except for the overview, one of its detail pages. */
export function isPageActive(page: EngineeringPage, path: string): boolean {
  if (path === page.href) return true;
  return page.href !== ENGINEERING_ROOT && path.startsWith(page.href + '/');
}

export function activeSection(path: string): EngineeringSection | undefined {
  return ENGINEERING_SECTIONS.find(section => section.pages.some(page => isPageActive(page, path)));
}

export function isEngineeringPath(path: string): boolean {
  return path === ENGINEERING_ROOT || path.startsWith(ENGINEERING_ROOT + '/');
}
