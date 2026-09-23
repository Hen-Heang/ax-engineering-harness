# Frontend — ax-engineering-harness

One frontend: `apps/web`, the **AX Engineering Console**. It is a developer console,
documentation site, configuration explorer, and architecture visualization — not a
SaaS dashboard, chatbot, or marketing page. Written from the repository on
2026-09-23.

## What discovery found

- an app/ directory, which a Next.js App Router project uses for routes — `apps/web/app/`
- a components/ directory exists — `apps/web/components/`
- Next.js configuration is present — `apps/web/next.config.ts`
- next is declared as a dependency — `apps/web/package.json`
- react is declared as a dependency — `apps/web/package.json`

## Stack

Next.js 16.3.4 (App Router, Turbopack), React 19.3, TypeScript 5.9, Tailwind CSS 4.3,
Radix UI primitives with shadcn-style wrappers, `lucide-react` icons,
`@xyflow/react` 12.11 for node graphs. ESLint 9 with `eslint-config-next`.

## Routes

Sixteen pages under `apps/web/app/`, grouped as the navigation groups them:

- Overview `/`, `architecture/`, `workflow/`
- Building blocks: `profiles/`, `agents/`, `skills/`
- Integrations: `tools/`, `policies/`
- Quality: `quality/`, `evals/`, `runs/`
- Adoption: `projects/`
- Reference: `docs/`
- Config Explorer: `config/` and `config/[kind]/[id]/`

## Where the content comes from

The console does not hardcode documentation. `lib/catalog.ts` holds the explicit
public allowlist; `lib/definitions.ts` imports `@ax-harness/core` and turns a
definition into the labelled sections a page renders, so a page cannot describe a
field the definition does not have, and a definition that gains a limitation shows
it without anyone editing a page. `lib/graph.ts` and `lib/simulation.ts` back the
React Flow visualization and the adoption simulator.

**Security boundary, stated in `next.config.ts` and enforced by
`apps/web/tests/boundary.test.ts`:** the catalog is compiled into the bundle. There
is no request-time filesystem access and no server action that could read arbitrary
repository files. Nothing under `projects/` reaches the browser or the deployment.

## Shared vs. local components

- `components/console/` — the console's own building blocks: `console-shell`,
  `console-nav`, `page-header`, `config-tree`, `definition-list`,
  `definition-sections`, `source-block`, `graph-view`, `capability-matrix`,
  `stack-simulator`, `status-badge`, `outcome-badge`, `example-notice`.
- `components/ui/` — shadcn-style primitives: `badge`, `button`, `card`,
  `separator`, `sheet`. Prefer adding a primitive here over rebuilding one.

## Expectations a change has to meet

- Responsive down to **428px** and narrower. The sidebar becomes a Sheet; no
  accidental horizontal overflow. `e2e/responsive.spec.ts` and
  `e2e/navigation-narrow.spec.ts` check this.
- Accessibility is checked with `@axe-core/playwright` in `e2e/accessibility.spec.ts`.
  Visible focus, keyboard access, contrast, accessible tap targets.
- Diagrams use `fitView` and need a text alternative; React Flow is for genuine node
  relationships only.
- House style: technical, minimal, calm, strong typography, subtle borders,
  restrained accent, dark mode. No glowing cards, heavy gradients, glassmorphism,
  AI-purple styling, or fabricated metrics.
- Anything static that looks like a result must be labelled **Demo** or **Example**.
