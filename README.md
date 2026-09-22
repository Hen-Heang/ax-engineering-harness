# AX Engineering Harness

A reusable engineering layer for reliable AI-assisted software development.

Context · Agents · Skills · MCP · Guardrails · Quality Gates · Evals

**Experimental / Learning Project — Foundation v1 + controlled local execution implemented.**

This backend-first project explores how human direction, context, reusable
procedures, controlled tools, verification, and evaluation improve AI-assisted
engineering. It builds on Java, Spring Boot, SQL, and PostgreSQL while learning
and validating agent harnesses, MCP, evaluation, and delivery practices.

## What works today

- Versioned JSON Schemas with generated TypeScript types for projects, profiles,
  agents, skills, policies, adapters, pipelines, workflows, evals, runs and handoffs.
- YAML validation, required gate-command checks, and explicit high-impact denials.
- Context-reference checks including missing files and symlink escape.
- Profile resolution against a built-in registry; unknown profiles fail.
- Composed multi-area profiles, supporting-evidence reporting, and affected-area
  analysis that decides which roles a change involves.
- Maven/Gradle/Node build detection at one explicit root, with Windows and POSIX
  wrapper forms. Ambiguous evidence fails instead of guessing.
- Eight roles, ten procedures, a capability vocabulary, and two vendor adapters,
  with cross-definition checks that keep them coherent.
- Quality pipeline planning that keeps passed, failed, unavailable and unrun
  distinct, a lifecycle with bounded retries, eval scoring, and handoff checking.
- A local read-only CLI, typecheck, automated tests, and package build.
- `ax init` creates a complete starter surface for Claude Code: entrypoint,
  conservative settings, project metadata, rules, skills, role prompts, and a
  documentation index, while preserving existing files.
- Browser verification of every console page at four widths, with automated
  accessibility checks, run as part of `npm run check`.
- An `apps/web` console with persistent navigation, a mobile sheet, an Overview page
  whose status labels come from the definitions, read-only architecture and workflow
  diagrams with a full text alternative, pages for every building block, a
  configuration explorer, quality, evals, runs, adoption with a stack simulator, and
  docs. Tests assert the console can reach no repository file.

The harness can now **run the quality gates a project declares**, through
`ax run --execute`, checking the acting role's capability first. That is the only
thing it executes. Defining a role still starts no agent, no evaluation runs, no MCP
tool is connected, and the console itself runs nothing. Reporting is the default:
`ax run` without `--execute` changes nothing. No production maturity or live
metrics are claimed.

## Architecture

```text
Human → AX Harness Core → Agent roles → Controlled tools → Software
                  ↑                                  ↓
                  └──── Feedback ← Verification ─────┘

AX Harness Core → Codex adapter → AGENTS.md
                → Claude adapter → CLAUDE.md
```

Core contracts are vendor-neutral. Profiles describe stack conventions; agents
are roles; skills are procedures; tools provide capabilities; policies bound
access. Tests evaluate software; evals evaluate agent behavior.

## Quick start

Use Node.js 24 LTS and npm. Existing Java projects retain their own toolchains.
Run `npx playwright install chromium` once before the browser tests can run.

```sh
npm ci
npm run ax -- init          # propose an adoption for a project, writing nothing
npm run ax -- validate      # resolve and check a project declaration
npm run ax -- doctor        # report whether a project is ready, running nothing
npm run ax -- quality       # plan the quality pipeline for a project
npm run ax -- quality --execute   # actually run the declared command gates
npm run ax -- policy        # print the capability matrix
npm run e2e                 # browser tests at four widths, with accessibility checks
npm run check               # everything above, including the browser tests
npm run dev --workspace @ax-harness/web   # run the console locally
```

`check` runs the new Harness typecheck, tests, and build, not legacy Java builds.

## Applying to another project

`ax init` proposes a starting point. It reads manifest names at the project root,
recommends a profile, and shows exactly what it would create — writing nothing until
you ask again with `--write`:

```sh
npm run ax -- init /path/to/your-project
npm run ax -- init --write /path/to/your-project
```

The generated adoption includes the Harness declaration and context under `.ax/`,
the vendor-neutral `AGENTS.md`, and a conservative Claude Code starter pack under
`.claude/`: an entrypoint, settings, project metadata, rules, planning/development/
review skills, role prompts, and a documentation index. These are generic
foundations modelled on a mature team workspace; they do not invent the project's
domain rules, connect tools, start agents, or grant database access. Existing files
are never replaced, so an established `.claude/` workspace is preserved file by file.

It enables a gate where either the chosen profile or the project's own manifest
supplies a command for it, so the generated declaration describes the project and
validates immediately. A command read from the project — an npm script, a Maven
wrapper goal — is declared explicitly and wins over the profile default. Existing files are never replaced: an `AGENTS.md`
already present is left exactly as it is and a template is written beside it for you
to merge by hand. Where two build systems are present, it refuses to choose and asks
for `--profile`.

To write the declaration yourself instead, use the
[current declaration](.ax/project.yaml) as a structural example, replacing commands
and context references with your own. Validate it from this checkout:

```sh
npm run ax -- validate /path/to/your-project/.ax/project.yaml
npm run ax -- doctor /path/to/your-project/.ax/project.yaml
```

`doctor` reports what is declared, what resolves on disk, and which gates could run,
then lists what is missing. It executes no project command, so it is safe to point at
a repository before you trust it.

`project.profile` must name a built-in profile. A profile may fill in commands the
declaration omits; commands you declare always win. Set `project.build_system`
when several build manifests sit in one root. See the
[configuration documentation](docs/project-configuration.md) for fields and limits,
and [profiles](docs/profiles.md) for the profile contract.

## Target profiles

| Profile | Status |
| --- | --- |
| `harness-tooling` — this repository's Node workspace | Implemented |
| `java-spring` — Java / Spring, Maven or Gradle | Experimental |
| `nextjs-react` — Next.js App Router on Node | Experimental |
| `fullstack` — composed backend and frontend areas | Experimental |
| Multi-repository execution | Planned; rejected by current schema |

Profiles supply only commands a project reliably has. `java-spring` supplies build
and test; Java has no single standard lint, typecheck, security, or integration-test
command. `nextjs-react` supplies only build and security, because a Next.js linter
is optional, no typecheck or test script is scaffolded, and Playwright is never
assumed. `fullstack` supplies nothing at all: it resolves a backend and a frontend
area with their own profiles and runners, and the project declares commands that
cover both. Neither has been validated against the legacy projects preserved here.

## Roles, procedures and permissions

Eight roles (Investigator, Planner, Backend Engineer, Frontend Engineer, Database
Reviewer, Security Reviewer, QA Reviewer, Integration Reviewer) follow ten
procedures (investigate, plan-feature, implement-feature, debug, backend-review,
frontend-review, sql-review, security-review, test, handoff).

Two of the eight roles may change a file. None may write a database, push to the
default branch, force push, deploy to production, or read a secret. Opening a pull
request requires human approval. Run `npm run ax -- policy` to print the matrix
from the definitions themselves.

See [agents and skills](docs/agents-and-skills.md), [policies](docs/policies.md),
and [adapters](docs/adapters.md).

## Quality, workflow and evaluation

Gate outcomes keep **passed, failed, unavailable and unrun distinct**; a gate
nobody could run and a gate nobody did run have not passed, and a pipeline that
gates nothing does not report success. The lifecycle permits only declared
transitions, and a failure path is bounded by the project's declared retry limit.
Evals assess agent behavior rather than software: a missing criterion scores zero,
and forbidden behavior is disqualifying rather than a deduction. Run records must
declare whether they are an example or a real execution, and an unmeasured value is
absent rather than zero.

See [quality gates and evals](docs/quality-and-evals.md),
[workflow and handoff](docs/workflow.md), and
[the visualizations](docs/visualizations.md).

## Repository structure

```text
.ax/                  Repository configuration declaration
harness/              Schemas, validation, resolution, registries, CLI, tests
harness/profiles/     Built-in profile definitions
harness/agents/       Role definitions
harness/skills/       Procedure definitions
harness/policies/     Capability vocabulary
harness/adapters/     Vendor entrypoint definitions
harness/quality/      Quality pipeline definition
harness/workflow/     Lifecycle definition
harness/architecture/ Architecture map definition
harness/evals/        Evaluation definitions
harness/runs/         Example run records, never real executions
apps/web/             AX Engineering Console, rendering the allowlisted catalog
docs/                 Architecture, audit, configuration, building blocks, plan
AGENTS.md             Shared instructions and preservation boundaries
CLAUDE.md             Claude Code adapter surface
HISTORY.md            Original dev-lab README
projects/             Preserved pre-harness projects, unchanged
  AuthHub/            Independent Gradle projects
  heang-api-center/   Maven project
  heang-dev-lab/      Maven project
  spring-boot-lab/    Labs, including the divergent AuthHub copy
```

The four trees under `projects/` predate the harness and are kept exactly as
they were. They share one parent directory and nothing else: each keeps its own
build, wrapper, and instructions, and none is part of the npm workspaces. See
[the preserved project index](docs/legacy-projects.md).

Integrations and additional core capabilities arrive in their implementation
phases. All existing project trees remain in place.

## Safety philosophy

Least privilege, explicit tools, isolated work, quality gates, and human approval.
V1 declarations forbid main/force pushes, production deployment, DB writes, and
secrets access, and the capability vocabulary denies the same five to every role.
Profiles may only contribute commands; they cannot relax a permission or mark an
unsupplied gate as satisfied. None of this sandboxes an external agent:
enforcement requires the future controlled execution/tool layer. Never put
credentials in configuration. The future public catalog must only include
explicitly allowlisted safe files.

## Web showcase and roadmap

The **AX Engineering Console** in `apps/web` renders an explicit allowlisted
catalog built from the real definitions, so the site cannot drift from the harness.
It reads no repository file, runs no command, and records no execution, and tests
enforce that. Gate execution lives in the CLI, not here. Navigation, architecture and workflow diagrams, the configuration
explorer, and the adoption simulator arrive in later phases; demo runs and evals
stay labelled as examples. See [the console](docs/web-console.md).

The [implementation plan](docs/implementation-plan.md) tracks twelve phases.
Every planned phase is implemented. What remains is execution: gate running, MCP
connections, real runs and policy enforcement, none of which exist yet.

See [architecture](docs/architecture.md), [audit](docs/repository-audit.md),
[the preserved project index](docs/legacy-projects.md), and
[history](HISTORY.md). This is an evolving learning project, not an expertise or
production-adoption claim.

## Licence

MIT — see [LICENSE](LICENSE).

That covers the work written for this project: `harness/`, `apps/web/`, `docs/`,
`.ax/` and the root tooling. It does not extend to the preserved learning projects
under `projects/` — `AuthHub/`, `heang-api-center/`, `heang-dev-lab/` and
`spring-boot-lab/` — which predate the harness and contain material derived from
tutorials and framework documentation. Those keep whatever terms their original
sources carry;
[NOTICE](NOTICE) explains the boundary, and nothing from them is published by the
console.
