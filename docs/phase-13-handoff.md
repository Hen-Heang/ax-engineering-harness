# Phase 13 handoff

> **The command names below are historical.** This records phase 13 as it stood,
> when the generated Claude commands were `/dev-plan`, `/develop`, `/debug`,
> `/code-review`, `/ui-review` and `/verify`. Phase 14 renamed them to `/ax-plan`,
> `/ax-dev`, `/ax-debug`, `/ax-review`, `/ax-ui-review` and `/ax-verify`; `/ax-task`
> and `/ax-init` were already namespaced and did not change. Everything else here
> still holds. For the current names see [adapters](adapters.md) and the README, and
> for a project adopted before 0.2.0 see `ax migrate`.

Goal: turn the harness from something you operate inside its own checkout into
something you install once and use from any repository — a real `ax` command, a
global `/ax-init` skill for Claude Code, and installers for both platforms.

Status: complete. The acceptance flow works from an unrelated directory: install,
`ax init`, `ax init --write`, `ax doctor`, `ax validate`, then `/ax-init` inside
Claude Code. Execution beyond `ax quality --execute` — connecting tools, recording
real agent runs, enforcing policy at the point of access — remains unbuilt.

## Completed

**A CLI package.** `harness/cli/index.ts` (one 393-line file, reachable only through
`npm run ax --`) became `packages/cli`, a package named `@ax-harness/cli` with
`bin: { ax }`. It is split into a dispatcher, an argument parser, help text, and one
module per command. `--help`, per-command `--help`, and `--version` exist; the
version is read from the package manifest rather than written a second time.

**Exit codes as a contract.** 0 succeeded, 1 ran and reported a failure, 2 the
command line itself was wrong. An unrecognised flag is refused rather than ignored,
and usage errors print help to stderr so a caller piping stdout still sees both.

**Current-directory adoption.** `ax init` defaults to `.`, so the intended use is
`cd my-project && ax init`. Preview remains the default and `--write` remains
explicit. The CLI notices when it was reached through `npm run ax --` and spells its
own advice that way instead of telling you to type a command you have not installed.

**Profile confirmation.** A `package.json` no longer selects a stack profile on its
own. A build system may declare `confirm.dependencies` and `confirm.files`, and
adoption refuses to recommend an unconfirmed profile, naming what it looked for. An
explicitly chosen profile is still honoured; a missing signal is reported instead.

**The Claude adapter moved to the adapter.** The generated `.claude/` pack left
`harness/core/init/claude-pack.ts` for `harness/adapters/claude/`, and grew from
four skills and five roles to seven of each — `/ax-task`, `/debug` and `/verify` are
new, and every skill now carries the frontmatter that makes it invocable rather than
merely readable. `harness/core/**` imports nothing from `harness/adapters/**`: a pack
reaches `planInit` as an argument the CLI supplies.

**A global skill.** `ax claude-skill --write` installs `/ax-init` into
`$CLAUDE_CONFIG_DIR` or `~/.claude`, from one repository-owned source.

**Installers.** `install.ps1` and `install.sh` check prerequisites, build, link `ax`,
verify `ax --version`, and install the skill by calling the CLI — so neither script
carries a copy of the skill text.

Changed areas: `packages/cli/` (new), `harness/adapters/claude/` (new),
`harness/core/manifest/` (new), `harness/core/profiles/confirm.ts` (new),
`harness/schemas/profile.schema.json`, `harness/profiles/nextjs-react/`,
`harness/core/init/plan.ts`, `harness/core/capability/detect.ts`, `harness/index.ts`,
`install.ps1`, `install.sh`, root `package.json`, `README.md`, and `docs/`. No file
under `projects/` changed.

## Decisions

- **A separate CLI package, not a `bin` on core.** The console consumes
  `@ax-harness/core`, and CLI presentation, process handling and exit codes have no
  business in the library a browser build pulls from. The dependency direction is now
  core ← {cli, web}, and it is a package boundary rather than a convention.
- **Both packages stay `private`.** `npm publish` refusing a private package is the
  safety property that was asked for. Removing the flag is the deliberate release
  step, and the packaging is otherwise ready for it.
- **Core supplies no default adapter pack.** Defaulting to the Claude pack inside
  `planInit` would have put a vendor import in the module that owns the
  vendor-neutral declaration. The CLI is the composition root and passes it in. The
  cost is that `planInit({ root })` alone writes no `.claude/`; the benefit is that
  the architecture rule is enforced by the import graph rather than by a comment.
- **Confirmation recommends; it never overrules.** `--profile` is a decision somebody
  made. Where nothing confirms it, that is reported as a note and the adoption
  proceeds.
- **A differing global skill file is kept, not replaced.** It might be theirs. The
  CLI says so and `--force` is what replaces it, which is the same reasoning as
  `ax init` writing `.ax/AGENTS.template.md` beside an existing `AGENTS.md`.
- **Fixtures are copied before use.** The end-to-end tests copy
  `packages/cli/tests/fixtures/*` into a temporary directory. A test that adopted a
  fixture in place would leave a half-adopted project in the repository and pass on
  the second run for the wrong reason.
- **`ax claude-skill` names its vendor.** AX is vendor-neutral and Claude is one
  adapter, so the command that writes into a Claude directory says so rather than
  pretending to be generic.

## Defects found and fixed

- **`@ax-harness/core` would have published its sources and tests, and no `dist`.**
  It had no `files` field, so npm fell back to `.gitignore`, which excludes `dist` —
  the exact directory its `exports` point at. `npm pack --dry-run` now shows 145
  files, all `dist` plus the manifest, README and licence.
- **`ax … | head` crashed.** A closed pipe raised an unhandled `EPIPE` and Node
  printed a stack trace over a command that had done what was asked. Only `EPIPE` is
  now tolerated; any other stream error still surfaces.
- **The generated `.claude/CLAUDE.md` listed its rules twice**, one line of it stale.

## Validation

On Windows with Node 25.2.1, `npm run check` passed end to end: harness build, CLI
build, three typechecks, console lint, **184 harness tests, 42 CLI tests, 39 console
tests**, the console build, and **238 browser tests** across four viewport projects.

The CLI tests include ten end-to-end adoptions — `init` → `init --write` → `doctor`
→ `validate` — against Maven, Gradle, Next.js and plain-Node fixtures copied into
temporary directories.

Also run by hand:

- `install.ps1` against this clone: built, linked, verified `ax --version`, and
  installed `/ax-init` to `C:\Users\user\.claude\skills\ax-init\SKILL.md`.
- `install.sh --skip-skill` under Git Bash on the same machine, including its
  `$prefix/ax` fallback for a global bin directory with no `bin/` subdirectory.
- `npm link --workspace @ax-harness/cli`, then `ax --version`, `ax init`,
  `ax init --write`, `ax doctor`, `ax validate` and `ax quality` from a temporary
  Spring Boot Maven repository outside this checkout. All exited 0.
- `npm pack --dry-run` for both packages, inspected for sources, tests, fixtures,
  environment files and credentials. Both are `dist` plus metadata.

Not verified: Linux, macOS, Node 24, `install.sh` on a real POSIX machine, the
`irm | iex` and `curl | bash` paths (no release is published, so the raw URLs do not
yet serve these files), publishing, and any legacy Java build.

## Next steps

- Publish, which means deciding the npm scope, removing `private`, and tagging.
  Until then the installers build from source and say so.
- `install.sh` on a real macOS or Linux machine.
- A generic Node profile, so a plain Node service has something to be adopted as
  rather than only being refused.
- The execution layer the earlier phases left open: MCP tool connections, recorded
  agent runs, and policy enforced at the point of access rather than declared.
