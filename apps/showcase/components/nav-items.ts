/** The site's primary navigation, in order. */
export const NAV = [
  { href: '/features/', label: 'Features' },
  { href: '/demo/', label: 'Demo' },
  { href: '/getting-started/', label: 'Get started' },
  { href: '/reference/', label: 'Reference' },
  { href: '/roadmap/', label: 'Roadmap' },
] as const;

export function isCurrent(href: string, pathname: string): boolean {
  const path = pathname.endsWith('/') ? pathname : `${pathname}/`;
  return path === href || path.startsWith(href);
}
