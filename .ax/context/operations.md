# Operations — ax-engineering-harness

Written from the repository on 2026-09-23. This is a learning and portfolio project;
there is no production service with users behind it.

## What discovery found

- package.json declares a "start" script — `apps/web/package.json`

## How the CLI is distributed

There is no npm release. `install.sh` and `install.ps1` at the root build the CLI
from source and link it. Their own documented contract: they write to three places
and nowhere else — the source directory they build in, npm's global prefix (the `ax`
command), and the user's Claude configuration directory (the global `/ax-init`
skill, never overwritten without `--force`). They contain no credentials and ask for
none. Flags: `--ref`, `--install-dir`, `--source`, `--skip-skill`, `--force`.

`ax claude-skill` installs that same global skill on its own.

## How the console is deployed

Vercel. `.vercel/project.json` is present and gitignored. `apps/web` builds with
`vercel-build`, which builds `@ax-harness/core` from the workspace root first
because Vercel would otherwise treat `apps/web` as the project root;
`next.config.ts` sets `turbopack.root` to the workspace root for the same reason.

`.vercelignore` excludes `projects/` from the upload, so "the console publishes
nothing from the preserved projects" is true of the deployment artifact and not only
of the rendered pages. It also excludes `.next`, `harness/dist`, `test-results`, and
`playwright-report`.

## Runtime configuration and credentials

**No source file in `harness/`, `packages/cli/`, or `apps/web/` reads a configuration
or secret environment variable.** The only `process.env` uses are
`npm_lifecycle_event` in `packages/cli/src/invocation.ts` (to print the right
invocation in help text) and its counterparts in the CLI tests. The console's content
is compiled in, so there is nothing to configure at request time.

A gitignored `.env.local` exists at the root. It was not read, and nothing in the
three workspaces would consume it. `.gitignore` excludes `.env`, `.env.*`, and
`.vercel`. Never commit a value; never print one.

## Local commands

- `npm run dev` — builds core, then runs the console dev server.
- `npm run build` / `typecheck` / `lint` / `test` / `e2e` — per workspace, from root.
- `npm run check` — the full gate sequence. **~20 minutes; do not pipe it, since
  piping hides the real exit code.**
- `ax quality --execute` — the only thing that runs this project's declared gates.
  It is the person's decision, not a step of setup.

## Standing prohibitions

From `AGENTS.md` and this project's declared permissions, all `false`: no direct
push to `main`, no force push, no production deploy, no database write, no secrets
access. High-impact actions need human approval. The former Java/Spring trees under
`projects/` were moved out on 2026-11-30; do not bring them back without explicit
approval.

## Unknown

- Who operates the deployed console and under which Vercel account —
  **unknown**; `.vercel/project.json` is gitignored and was not read.
- Distribution licensing beyond the root MIT `LICENSE` and `NOTICE` —
  **partly unknown**; see `.ax/context/domain.md`.
