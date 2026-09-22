# Project inventory

Implemented: bounded discovery of project areas from known file and manifest names,
reported by `ax init` and used by `ax doctor` and the generated context starters.
Not implemented: reading source code, understanding business intent, or verifying
that anything discovered actually works.

Adoption asks a person to describe their repository, and the blank page is where
most adoptions stop. Discovery fills in the part a machine can establish safely —
that there is an `app/` directory and a `next.config.ts`, that `pom.xml` names a JPA
starter, that `.github/workflows/` exists — so the person is left with the part only
they can answer.

## Areas

| Area | Covers |
| --- | --- |
| Architecture | Repository layout, and where documented decisions live |
| Domain | The business served, and the vocabulary the code uses |
| Frontend | Framework, where views live, how it is styled |
| Backend and API | Server-side code and the interface it exposes |
| Database | The engine, the schema, and how it changes |
| Tests and quality | What the project checks about itself |
| Deployment and operations | How the project is built, shipped, and run |

Every area is reported on every run, including the ones nothing was found for. An
area left out of the report would read as absent, and absence is exactly what
bounded discovery cannot establish.

## What it does

Discovery looks up a fixed list of known names — manifests, framework configuration
files, and conventional directories — and reports what it found together with the
paths that support it:

```text
Frontend                  3 finding(s)
  an app/ directory, which a Next.js App Router project uses for routes
    apps/web/app/
  Next.js configuration is present
    apps/web/next.config.ts
  next is declared as a dependency
    apps/web/package.json
```

An area with no signal says so, and says where it looked, because "unknown, and here
is where I looked" is a fact while silence reads as absence:

```text
Database                  unknown
  looked for: src/main/resources/db/migration/, migrations/, prisma/,
  prisma/schema.prisma, drizzle.config.ts, flyway in pom.xml or build.gradle …
```

### Build roots

A monorepo keeps its frontend in `apps/web/`, not at the root. So beyond the project
root, four container directories — `apps/`, `packages/`, `services/`, `modules/` —
are listed one level deep, and a child is searched only if it holds a build manifest
of its own (`package.json`, `pom.xml`, `build.gradle`, `build.gradle.kts`). At most
eight such build roots are searched; `ax init` prints which ones, and says so when a
container held more than the cap allowed.

Requiring a manifest is what keeps this from becoming a walk. A child without one is
not a build root, so it is not searched and nothing inside it is listed.

## What it does not do

These bounds are printed with every inventory, so no finding can be read as more
than it is:

- Only known manifest and configuration names are checked, at the build roots
  listed in the report. There is no glob and no pattern match.
- No directory is scanned recursively, and no source file is read.
- The only files opened are `package.json`, parsed for script and dependency
  *names*, and Maven or Gradle build files, searched as text. No build file is
  evaluated, no lockfile or installed tree is consulted, and no version is
  interpreted.
- Environment files, keys, and credential files are excluded outright. A guard
  refuses them whatever the signal table says, and a test checks the table against
  that guard rather than trusting it.
- Nothing is executed. No build, test, migration, or project command runs.
- Findings are evidence of layout. A `next.config.ts` does not establish that Next
  is installed, that the build works, or what the application is for.

Discovery is deliberately not a code-reading step. When work is actually requested,
inspecting the code for that task is the assistant's job, and the context documents
tell it where to start.

## How it is used

**`ax init`** prints the inventory before it proposes anything, including when a
blocker means it can propose nothing — that is exactly when a person most needs to
see what is in their repository, because it tells them which profile to choose.

It then proposes a context starter for `architecture`, `domain` and `database`, plus
every other area something was found for. Each starter carries the evidence and the
paths behind it under *What discovery found*, and the questions discovery could not
answer under *What discovery could not answer*. `ax init --write` creates only the
files that are missing; an existing file is kept byte-for-byte, whatever the flag
says.

**`ax doctor`** reports declared references that do not resolve, and separately
reports an area that has evidence but no declared document:

```text
operations            UNDECLARED  found Dockerfile, .github/workflows/
```

That is an observation with its evidence attached, phrased as optional. Context is
a document a person maintains; nothing in the harness reads one automatically, and
no gate, policy, or permission depends on one existing.

Completing a starter is the point. Replace the evidence with verified facts, delete
what turned out not to matter, and write `**unknown**` where something matters but
could not be established:

```markdown
- Retention policy: **unknown** — not found in code or docs; ask the team.
```

An unanswered prompt left in place is worse than an empty file, because it reads as
though the question was considered. A wrong fact is worse still, because everything
downstream relies on it.

## Reference

- `harness/core/inventory/discover.ts` — the signal table and the bounds.
- `harness/core/init/plan.ts` — how starters are proposed.
- `harness/core/doctor/inspect.ts` — how undeclared areas are reported.
- `harness/tests/inventory.test.ts` — the bounds, checked rather than asserted.
- [Project configuration](project-configuration.md) — the `context` keys.
