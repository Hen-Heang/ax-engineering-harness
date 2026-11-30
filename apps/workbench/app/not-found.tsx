import Link from 'next/link';
import { buttonVariants } from '@ax-harness/reference/components/ui/button';

export default function NotFound() {
  return (
    <section className="grid grid-cols-1 max-w-prose gap-3 px-4 py-10 lg:px-6">
      <h1 className="text-lg font-semibold">Not found</h1>
      <p className="text-sm text-muted-foreground">
        No task or project has that identifier. It may have been registered in a different data home.
      </p>
      <div className="flex gap-2">
        <Link href="/tasks" className={buttonVariants({ variant: 'outline' })}>All tasks</Link>
        <Link href="/projects" className={buttonVariants({ variant: 'ghost' })}>Projects</Link>
      </div>
    </section>
  );
}
