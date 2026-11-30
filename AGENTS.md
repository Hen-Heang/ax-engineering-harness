# AX Engineering Harness — repository instructions

Read `docs/implementation-plan.md` and the current package instructions before changes.

## Scope and preservation

- Evolve this repository; never create a replacement repository.
- The four pre-harness Java/Spring projects (`AuthHub`, `heang-api-center`,
  `heang-dev-lab`, `spring-boot-lab`) were moved out of this repository on
  2026-11-30 with the user's explicit approval, because the project no longer
  focuses on Spring. They remain unchanged outside the repository and in git
  history before that date. Do not bring them back without explicit approval.
- The `java-spring` profile stays: it serves adopting projects, not this one.
- Keep changes and commits scoped to the current implementation phase.
- Do not recursively run legacy applications, tests, database setup, or migrations.

## Architecture

- Generic contracts belong to `harness/core` and `harness/schemas`.
- Stack assumptions belong to profiles; vendor instructions belong to adapters.
- `harness/core/**` may import adapter *definitions* (`adapters/*/adapter.json`,
  which are catalog data) but never adapter *behaviour*. A vendor surface reaches an
  adoption as an argument the CLI passes, never as an import core makes.
- `@ax-harness/cli` and `@ax-harness/web` both depend on `@ax-harness/core`, and
  core depends on neither. Do not put CLI or console code in the core package.
- `apps/workbench` is a local-only application that reads the person's records and
  registered project roots. Never deploy it, never bind it beyond 127.0.0.1, and never
  let `apps/web` import it. See `docs/workbench.md`.
- The workbench starts the person's own `claude` only on their click, with a fixed
  read-only argument vector, the prompt on stdin, and API keys withheld. Never add
  shell execution, request-supplied arguments, `bypassPermissions`/`acceptEdits`,
  automatic or looping turns, or reads of a client's credential or transcript files.
- Agent means role; skill means procedure. Do not introduce automatic parallel
  agent execution merely because multiple roles are defined.
- JSON Schema is authoritative for configuration. Regenerate types after edits.
- Keep the public website dependent on explicitly allowlisted safe definitions.
  Never publish arbitrary repository files or local run artifacts.

## Verification and permissions

- Run `npm run check` for Harness changes. Report failed or unrun checks honestly.
- Configuration validation does not authorize command execution or tool access.
- Never push directly to main, force push, deploy production, expose credentials,
  or write to a database as an implied step of Harness development.
- Use accurate Implemented, Experimental, and Planned labels. Never invent runs,
  evaluations, metrics, costs, or production adoption claims.
- Describe the project as backend-first learning, experimentation, and validation.
