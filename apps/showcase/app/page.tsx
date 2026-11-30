import Link from 'next/link';
import { ArrowRight, Laptop, Lock, ScrollText } from 'lucide-react';
import { catalogSummary } from '@ax-harness/reference/lib/catalog';
import { REPOSITORY } from '@/components/site-header';

const loop = ['Task', 'Prompt template', 'Your assistant', 'Structured result', 'Your review'];

const facts = [
  {
    Icon: Laptop,
    title: 'Runs on your machine',
    body: 'Axweft binds 127.0.0.1 and unlocks with a secret its launcher prints. It is never hosted; this site is a description of it, not a copy of it.',
  },
  {
    Icon: Lock,
    title: 'Read-only by default',
    body: 'Claude Code is off until you turn it on, and then starts only on your click, in plan mode, able to read and search but not edit, run commands or use MCP tools.',
  },
  {
    Icon: ScrollText,
    title: 'Claims stay claims',
    body: 'An assistant’s structured result is shown as unverified. Acceptance checks you take from it start unrun, and an unrun check is never reported as passed.',
  },
];

export default function Home() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-12 px-4 py-10 lg:px-6 lg:py-14">
      <header className="flex flex-col gap-4">
        <p className="w-fit rounded-md border px-2 py-0.5 text-xs text-muted-foreground">Experimental · learning project</p>
        <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
          Axweft — a local AI engineering workspace
        </h1>
        <p className="max-w-2xl text-base text-muted-foreground text-pretty">
          Register your repositories, capture a task, and work through it with an AI assistant from a
          prompt template — with the conversation, raw output and result kept beside the task. Built on
          the AX Engineering Harness: a vendor-neutral layer of roles, procedures, policies and quality
          gates for reliable AI-assisted development.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/reference/" className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Explore the reference <ArrowRight className="size-4" aria-hidden />
          </Link>
          <a href={REPOSITORY} className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
            Source on GitHub
          </a>
        </div>
      </header>

      <section aria-labelledby="loop" className="flex flex-col gap-3">
        <h2 id="loop" className="text-sm font-semibold">One task, end to end</h2>
        <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
          {loop.map((step, index) => (
            <li key={step} className="flex items-center gap-1.5">
              <span className="rounded-md border bg-card px-2.5 py-1 text-sm">{step}</span>
              {index < loop.length - 1 && <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
            </li>
          ))}
        </ol>
      </section>

      <section aria-label="How it behaves" className="grid gap-4 sm:grid-cols-3">
        {facts.map(({ Icon, title, body }) => (
          <div key={title} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
            <Icon className="size-4 text-muted-foreground" aria-hidden />
            <h2 className="text-sm font-semibold">{title}</h2>
            <p className="text-sm text-muted-foreground text-pretty">{body}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="run" className="flex flex-col gap-3">
        <h2 id="run" className="text-sm font-semibold">Run it locally</h2>
        <p className="text-sm text-muted-foreground">Node.js 24 or later. The first start builds the app, then opens it in your browser.</p>
        {/* It may scroll sideways on a phone, so it takes focus and can be scrolled from the keyboard. */}
        <pre tabIndex={0} role="region" aria-label="Commands to run Axweft" className="overflow-x-auto rounded-lg border bg-muted px-4 py-3 font-mono text-[0.8125rem] outline-none focus-visible:ring-2 focus-visible:ring-ring"><code>{`git clone ${REPOSITORY}
cd ax-engineering-harness
npm ci
npm run axweft`}</code></pre>
      </section>

      <section aria-labelledby="reference" className="flex flex-col gap-3">
        <h2 id="reference" className="text-sm font-semibold">What is behind it</h2>
        <p className="max-w-2xl text-sm text-muted-foreground text-pretty">
          The <Link href="/reference/" className="underline underline-offset-4 hover:no-underline">engineering reference</Link> renders
          the harness’s {catalogSummary.total} definitions — {catalogSummary.counts.agent} agent roles,{' '}
          {catalogSummary.counts.skill} skills, {catalogSummary.counts.profile} stack profiles and the
          policies, quality gates and evaluations around them — read-only, from an allowlisted catalog.
          Example runs and scores there are labelled as examples; none is a record of real work.
        </p>
      </section>
    </div>
  );
}
