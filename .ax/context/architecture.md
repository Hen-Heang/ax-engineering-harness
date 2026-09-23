# Architecture — ax-engineering-harness

This repository is the AX Engineering Harness itself: a vendor-neutral engineering
layer for AI-assisted software development, plus the CLI and web console that ship
with it. It is a learning and portfolio project, not a product with production
adopters. Written from the repository on 2026-09-23.

## What discovery found

- a README describes this repository — `README.md`, `packages/cli/README.md`
- an architecture document is checked in — `docs/architecture.md`
- a documentation directory exists — `docs/`
- an apps/ directory suggests several deployable units — `apps/`
- a packages/ directory suggests shared internal libraries — `packages/`
- package.json declares workspaces, so this is a monorepo — `package.json`

## Modules, and what each one owns

An npm workspace root (`package.json`) with exactly three members. Everything else
at the root is documentation, installers, or preserved legacy code.

- `harness/` — `@ax-harness/core`. The vendor-neutral library, and the only place
  reusable concepts live. `harness/schemas/` holds 13 JSON Schemas and is the
  authoritative contract; `harness/config/*.generated.ts` is generated from them and
  is not edited by hand. `harness/core/` holds the behaviour, one directory per
  concern: `profiles`, `buildsystem`, `permissions`, `database`, `quality`,
  `workflow`, `evals`, `observability`, `context`, `init`, `inventory`, `doctor`,
  `manifest`, `capability`, `execution`, `handoff`, `agents`, `architecture`.
  Definition data sits beside it as JSON under `harness/profiles/`, `agents/`,
  `skills/`, `adapters/`, `policies/`, `evals/`, `quality/`, `workflow/`,
  `architecture/`, `runs/`. `harness/index.ts` is the single public export surface.
- `packages/cli/` — `@ax-harness/cli`. The `ax` command, one file per subcommand in
  `src/commands/`: `init`, `doctor`, `validate`, `quality`, `migrate`, `policy`,
  `claude-skill`. It is the only place that turns core results into terminal output.
- `apps/web/` — `@ax-harness/web`. Next.js 16 App Router console, 16 routes under
  `app/`, presentation components in `components/console/` and shadcn-style
  primitives in `components/ui/`. It reads the harness through `lib/definitions.ts`
  and `lib/catalog.ts`, never the filesystem.
- `projects/` — four preserved Java/Spring trees (`AuthHub`, `heang-api-center`,
  `heang-dev-lab`, `spring-boot-lab`). Deliberately outside the npm workspaces and
  outside the Vercel upload (`.vercelignore`). Nothing in the harness builds, tests,
  or reads them.

## Decisions that shape everything else

- **Core depends on neither the CLI nor the console; both depend on core.** Core may
  import adapter *definitions* (`adapters/*/adapter.json`, catalog data) but never
  adapter *behaviour*. This is enforced by `harness/tests/boundaries.test.ts` and
  `packages/cli/tests/boundaries.test.ts`, not merely asserted in prose.
- **Stack assumptions live in profile data, never in core.** Four profiles exist:
  `java-spring`, `nextjs-react`, `fullstack`, `harness-tooling`.
- **JSON Schema is authoritative; TypeScript types are generated from it.**
  `npm run generate:types --workspace @ax-harness/core` regenerates them, and
  `harness/tests/schema-types.test.ts` fails on drift.
- **Validation never executes anything.** Resolving a profile, planning quality, and
  running `doctor` are filesystem lookups. Commands run only under
  `ax quality --execute`.
- **The console renders a compiled allowlisted catalog.** `apps/web/next.config.ts`
  records that there is no request-time filesystem access and no server action that
  could read arbitrary repository files.
- **Agent means role; skill means procedure.** Eight agent definitions and ten skill
  definitions exist as data. Definitions do not mean agents run.

## Known gaps

- `docs/architecture.md` — the file this project's declaration names as its
  architecture context — is **stale**. It describes the repository as "Phase 2
  configuration foundation" where "only the configuration package currently exists
  as executable functionality". Profiles, permissions, quality execution, evals,
  runs, the CLI, and the console have all been implemented since. Treat this file as
  the current description and `docs/architecture.md` as history until it is updated.
