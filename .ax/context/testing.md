# Testing and quality — ax-engineering-harness

Written from the repository on 2026-09-23. Commands below are the ones this
project's `.ax/project.yaml` declares; `ax doctor` reports all six as available.

## What discovery found

- a tests/ directory exists — `apps/web/tests/`, `packages/cli/tests/`
- an e2e/ directory exists — `apps/web/e2e/`
- Playwright configuration is present — `apps/web/playwright.config.ts`
- package.json declares a "test" script — `package.json`, `apps/web/package.json`, `packages/cli/package.json`
- package.json declares a "lint" script — `package.json`, `apps/web/package.json`
- package.json declares a "typecheck" script — `package.json`, `apps/web/package.json`, `packages/cli/package.json`
- package.json declares an "e2e" script — `package.json`, `apps/web/package.json`

## The suites

- `harness/tests/` — 24 test files, the bulk of the coverage. Node's built-in test
  runner via `tsx --test` (not Vitest; deliberate for a small library). Covers
  config, profiles, build-system detection, confirmation, composition, permissions,
  database policy and tool calls, quality planning and execution, evals, run
  storage, doctor, init, inventory, the Claude adapter, MCP and migration, schema/
  type drift, and the architecture boundaries.
- `packages/cli/tests/` — 6 files: CLI surface, migrate, claude-skill, run,
  end-to-end invocation, boundaries.
- `apps/web/tests/` — 6 files: catalog, definitions, graph, navigation, simulation,
  and the public-content boundary.
- `apps/web/e2e/` — Playwright: `navigation-wide`, `navigation-narrow`,
  `responsive`, `accessibility`.

## What must pass before a change is proposed

`npm run check` runs the whole thing in order: build core → build CLI → typecheck
all three workspaces → lint → test all three → build web → e2e.

**It takes roughly 20 minutes, and piping it hides the real exit code.** Run it
unpiped and read the exit code.

Individual gates, as declared:

| Gate | Command |
| --- | --- |
| build | `npm run build` |
| lint | `npm run lint` |
| typecheck | `npm run typecheck` |
| unit tests | `npm test` |
| integration tests | `npm run e2e` |
| security | `npm audit --omit=dev` |

Review and human approval are **manual** gates. Agent evaluation is **disabled** in
this project's declaration.

## Two guard rails worth knowing about

- `harness/tests/boundaries.test.ts` and `packages/cli/tests/boundaries.test.ts`
  fail if core gains a dependency on CLI or console behaviour. The comment in the
  file is the reasoning: an import added two modules away breaks the rule silently
  and the build keeps working.
- `harness/tests/schema-types.test.ts` fails if the generated types drift from the
  schemas. Regenerate with
  `npm run generate:types --workspace @ax-harness/core` rather than editing
  `harness/config/*.generated.ts`.

## What is deliberately not covered

- `lint` only runs on `apps/web`; `@ax-harness/core` and `@ax-harness/cli` declare no
  lint script. A green lint run says nothing about those two.
- The four preserved trees under `projects/` are never built or tested here, and the
  original audit never established that their builds pass. A green `npm run check`
  is not evidence about them.
- Per `docs/claude-handoff.md`, verification has been on Windows only. Linux, macOS,
  and the Node 24 LTS pinned in `.nvmrc` have not been separately verified here.
- A gate that is unavailable, disabled, or unrun is reported as such. It is never
  reported as passed, and failures are never suppressed to make CI green.
