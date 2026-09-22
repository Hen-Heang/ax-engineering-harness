# Vendor adapters (v1)

An adapter is the file a vendor tool reads first, and nothing more. The reusable
concepts belong to the harness; adapters are surfaces onto it.

```text
                shared instructions
                        |
              ----------------------
              |                    |
        Codex adapter        Claude adapter
              |                    |
         AGENTS.md             CLAUDE.md
```

| Adapter | Vendor | Entrypoint | Shares |
| --- | --- | --- | --- |
| `codex` | OpenAI Codex | `AGENTS.md` | `AGENTS.md` |
| `claude` | Anthropic Claude Code | `CLAUDE.md` | `AGENTS.md` |

In this repository `AGENTS.md` is both the vendor-neutral instruction document and
the file Codex reads, so for that adapter the entrypoint and the shared document
are the same file. `CLAUDE.md` is a thin surface that defers to `AGENTS.md` rather
than restating it, and additionally imports `docs/claude-handoff.md`, which is a
session handoff rather than durable instruction.

A test asserts that every adapter's entrypoint and shared documents exist, and
that each adapter defers to `AGENTS.md`. An adapter that quietly stopped pointing
at the shared instructions would fail the suite.

## What the Claude adapter generates

The `claude` adapter owns three things beyond its entrypoint definition, all under
`harness/adapters/claude/`:

| Source | Installs to | Written by |
| --- | --- | --- |
| `pack.ts`, `rules.ts`, `skills.ts`, `agents.ts` | a project's `.claude/` | `ax init --write` |
| `global-skill.ts` | `~/.claude/skills/ax-init/SKILL.md` | `ax claude-skill --write` |
| `install.ts` | — | resolves the configuration directory and writes without replacing |

The project pack is an entrypoint, conservative settings, four rules, seven skills
(`/ax-task`, `/dev-plan`, `/develop`, `/debug`, `/code-review`, `/ui-review`,
`/verify`), seven role prompts, and a documentation index. The roles mirror the
vendor-neutral ones in `harness/agents/` rather than introducing a second set.

Two boundaries hold this together:

- **`harness/core/**` imports nothing from `harness/adapters/**`.** A pack reaches
  adoption as the `packs` argument to `planInit`, chosen by the CLI. Core plans and
  writes those files exactly like its own, including refusing to replace one that
  already exists — an adapter gets no privileged write path.
- **There is one copy of each generated text.** The installers call the CLI to write
  the global skill rather than carrying the text themselves, so no second version of
  it can drift out of step.

The global skill directory is `$CLAUDE_CONFIG_DIR` when set, and `~/.claude`
otherwise. A file already there whose contents differ is reported and kept; `--force`
is what replaces it.

## Rules

- An adapter holds no capabilities of its own. Permissions come from
  [policies](policies.md), not from which tool is being used.
- An adapter must not become a competing architecture. Renaming this project into
  a Claude harness or a Codex harness is explicitly out of scope.
- A vendor-specific instruction belongs in the adapter file. Anything reusable
  belongs in the shared documents.
- Nested projects keep their own `AGENTS.md` or `CLAUDE.md`, which apply when
  working inside them and are not overridden by the root files.

Definitions live in `harness/adapters/<id>/adapter.json`; the contract is
`harness/schemas/adapter.schema.json`.
