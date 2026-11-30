# Database — ax-engineering-harness

**This repository has no database of its own.** Nothing in the three npm workspaces
connects to one, no migration directory exists, no ORM or driver is declared, and no
schema is checked in. Written from the repository on 2026-09-23.

## What discovery found

- Nothing. `ax init` looked for Flyway, Liquibase, JPA, MyBatis, Prisma, Drizzle,
  TypeORM, `pg`, `mongoose`, `migrations/`, `db/migration/`, `schema.sql` and more —
  none are present at the project root or in `apps/workbench` or `packages/cli`.

## What is here instead: a database *policy*

The harness models database access as a safety matrix so that agents in *adopting*
projects are governed. That is code about databases, not a database.

- `harness/policies/default/database-policy.json` — the matrix itself.
- `harness/core/database/policy.ts`, `evaluate.ts`, `tool-call.ts` — evaluation.
- Operations: `metadata_read`, `data_read`, `data_write`, `schema_change`,
  `destructive`. Environments: `local`, `test`, and shared/production tiers.
- Shape of the rules: metadata is readable everywhere; rows are readable where
  nobody else depends on them; anything that changes data needs approval or is
  refused; a destructive operation additionally requires a disposable target.
- `database_write` is one of the five capabilities denied to every role outright.

This project's own declaration (`.ax/project.yaml`) sets `tools.database.enabled:
false` with `mode: metadata-only`, and `permissions.database_write: false`.
`ax doctor` reports "no MCP server configured in this repository".

## Boundary

The four Java/Spring trees that lived under `projects/` until 2026-11-30 (now moved
out of the repository) carried their own persistence configuration. `docs/repository-audit.md` records
that some of their configuration is credential-related and that some of their tests
require a database. **Those were not inspected in this pass and must not be read,
run, migrated, or published as part of harness work.** They are outside the npm
workspaces and excluded from deployment by `.vercelignore`.

## Unknown

- Whether the harness will ever own persistent storage — **unknown**; no such plan
  is recorded in `docs/implementation-plan.md` as read here. Run records are files
  under `.ax/runs/`, not rows.
