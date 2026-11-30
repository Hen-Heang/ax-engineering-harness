import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-3 px-4 py-10 lg:px-6">
      <h1 className="text-xl font-semibold tracking-tight">Not found</h1>
      <p className="text-sm text-muted-foreground">There is no page at this address.</p>
      <p className="text-sm">
        <Link href="/" className="underline underline-offset-4 hover:no-underline">Home</Link>
        {' · '}
        <Link href="/reference/" className="underline underline-offset-4 hover:no-underline">Reference</Link>
      </p>
    </div>
  );
}
