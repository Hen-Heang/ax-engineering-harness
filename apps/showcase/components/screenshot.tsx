import { SCREENS, type ScreenId } from '@/lib/content';
import { cn } from '@ax-harness/reference/lib/utils';

/**
 * A real Axweft screenshot (synthetic data), in the theme the page is showing. The image
 * for the other theme is display:none, which a browser does not download while lazy.
 */
export function Screenshot({ id, priority = false, className, caption = true }: { id: ScreenId; priority?: boolean; className?: string; caption?: boolean }) {
  const screen = SCREENS.find(item => item.id === id)!;
  const props = { width: 1440, height: 900, loading: priority ? 'eager' as const : 'lazy' as const, decoding: 'async' as const };
  return (
    <figure className={cn('flex flex-col gap-2', className)}>
      <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
        <div aria-hidden className="flex h-7 items-center gap-1.5 border-b bg-muted px-3">
          <span className="size-2.5 rounded-full bg-border" />
          <span className="size-2.5 rounded-full bg-border" />
          <span className="size-2.5 rounded-full bg-border" />
          <span className="ml-3 truncate font-mono text-[0.6875rem] text-muted-foreground">127.0.0.1:4317</span>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- a static export serves the file as it is */}
        <img src={`/screens/${id}-light.jpg`} alt={screen.alt} className="block h-auto w-full dark:hidden" {...props} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/screens/${id}-dark.jpg`} alt={screen.alt} className="hidden h-auto w-full dark:block" {...props} />
      </div>
      {caption ? <figcaption className="text-xs text-muted-foreground text-pretty">{screen.caption}</figcaption> : null}
    </figure>
  );
}
