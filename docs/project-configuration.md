# Project configuration (v1)

Implemented: strict YAML/JSON structure validation, required-command checks,
local context-reference checks, and profile resolution. Experimental: the v1
contract. Planned: permission evaluator, command execution, and run recording.

Use `.ax/project.yaml` inside a project. See this repository's declaration for a
complete example. `schemaVersion: 1` is required; unknown fields and coercion of
strings into booleans are rejected. All tool switches, high-impact denials,
quality flags, and limits must be explicit. Nothing is silently defaulted.

From the Harness checkout:

```sh
npm ci
ax validate
ax validate /path/to/another-project/.ax/project.yaml
```

Quote paths containing spaces. On Windows use a normal Windows path argument.
The CLI interprets the project root as the parent of the configuration's containing
directory: keep the file in `.ax/`. Context values use project-relative forward
slashes, even on Windows. Only Markdown references are supported initially.

## Fields

| Section | Contract |
| --- | --- |
| project | Name, `single-repo` mode, profile identifier, optional `build_system` |
| context | Optional Markdown references, one per project area (see below) |
| commands | Build, lint, typecheck, test, integration_test, security declarations |
| tools | Explicit codebase, docs, GitHub, metadata-only database switches |
| permissions | Main push, force push, production deployment, DB writes, secrets access must be false |
| delivery | Optional. `git.remote`, `git.default_branch`, and `deployment.targets` (id, environment, provider, workflow). No credential, URL or host; see below |
| quality | Explicit gates; review and human approval must stay true |
| limits | 0–5 retries; 1–3600 seconds declared maximum duration |

`quality.tests` requires `commands.test`; `integration_tests` requires
`integration_test`. The other executable gate names map directly. An enabled gate
must end up with a command: either declared here, or supplied by the profile
during resolution. A gate that neither source supplies fails. Disabled gates are
not reported as passed. Review, evaluation, and approval evidence is not
implemented or checked by configuration validation.

### Context

`context` accepts one optional Markdown reference per project area:

| Key | Covers |
| --- | --- |
| `architecture` | How the repository is laid out, and the decisions that constrain it |
| `domain` | The business the software serves, and the vocabulary its code uses |
| `frontend` | The user interface: framework, where views live, how it is styled |
| `backend` | Server-side code and the interface it exposes |
| `database` | The engine, the schema, and how it changes |
| `testing` | What the project checks about itself, and where those checks live |
| `operations` | How the project is built, shipped, and run outside a developer machine |

Every key is optional and the block may be empty. An absent key means no document
is declared — not that the area is absent. `frontend`, `backend`, `testing` and
`operations` were added after v1 shipped; a declaration written before they existed
stays valid, because adding optional keys cannot invalidate one.

Nothing reads these documents automatically and no gate depends on one. Validation
checks that a reference is project-relative, resolves within the project root, and
points at a regular file — metadata only, never contents — and declaring a
reference grants no access to anything. `ax doctor` reports a declared reference
that does not resolve, and separately reports an area
[discovery](project-inventory.md) found evidence for that no reference covers. The
second is an observation with its evidence attached, not a failure.

`ax init` proposes a starter for `architecture`, `domain` and `database`, plus every
other area discovery found something for, and writes them under `.ax/context/` when
run with `--write`. A starter that already exists is kept byte-for-byte.

### Database targets

`tools.database` stays a switch plus a `metadata-only` mode, and may additionally
name the databases the project has:

```yaml
tools:
  database:
    enabled: true
    mode: metadata-only
    targets:
      - { id: local-dev, environment: local, disposable: true }
      - { id: ci-scratch, environment: test, disposable: true }
      - { id: staging-replica, environment: staging, disposable: false }
      - { id: primary, environment: production, disposable: false }
```

`targets` is optional; a declaration written before it existed stays valid. Each
entry states an `environment` (`local`, `test`, `staging`, `production`) and whether
losing that database entirely would cost nobody anything. Both are stated outright
because an absent claim must not read as either answer, and the schema refuses a
production target described as disposable.

This list is the **only** place a database's environment or disposability may come
from. A proposed operation names a target; it cannot describe one. That is the point:
a generated plan or a prompt cannot assert that the database it wants to drop happens
to be a disposable test one, because it is not the thing being asked. A target no
declaration names is denied, and a target named twice is ambiguous and also denied.

A target contains no host, port, user, password, or connection string, and nothing
reads one. Declaring a target opens no connection and grants no access; see
[policies](policies.md) for what a declared target is then measured against.

### Database MCP bindings

A project may additionally name the database MCP servers it knows about, and the
tools a call may name on each:

```yaml
tools:
  database:
    enabled: false
    mode: metadata-only
    targets:
      - { id: local-dev, environment: local, disposable: true }
    mcp:
      - server: local-postgres      # the name the client configures
        target: local-dev           # a target declared above
        tools:
          - { name: list_tables, operation: metadata_read, arguments: [schema] }
          - { name: describe_table, operation: metadata_read, arguments: [schema, table] }
```

`mcp` is optional, and an absent list means no tool call can be recognised at all —
which is the default, and is a denial rather than an omission. Each binding is an
**allowlist**: a call naming a server, a tool, or an argument the list does not carry
is denied, and `operation` may only be `metadata_read`, so no binding can route a
row read, a write, a migration, or a destruction through a tool call.

Only argument *names* are declared and only names are compared. No argument value is
read, parsed, or classified — see [policies](policies.md) for why guessing at a
statement is refused outright.

A binding carries no command, argument vector, address, or credential, so nothing in
it could start a server or reach a database. Declaring one while `enabled` is
`false` is deliberately valid: that is what lets `ax doctor` notice the server is
configured in this repository anyway and fail on the disagreement.

`project.profile` must name a built-in profile; unknown identifiers fail.
`project.build_system` is optional and only needed when several build manifests
share one root, which would otherwise be rejected as ambiguous. See
[profiles](profiles.md) for resolution, detection, and precedence rules.
`multi-repo` mode is rejected until its contract and implementation exist.

`init --write` also creates a Claude Code starter surface under `.claude/`: an
entrypoint, conservative settings, project metadata, base/security/verification
rules (including UI and accessibility), the `ax-` prefixed commands
(`/ax-task`, `/ax-plan`, `/ax-dev`, `/ax-debug`, `/ax-review`, `/ax-ui-review`,
`/ax-verify`), planner/developer/frontend/reviewer/QA role prompts, and a
documentation index.
This is a generic foundation modelled on a mature team
workspace. It does not copy private team files, invent domain rules, connect MCP
servers, start agents, read secrets, or write databases. Existing files are kept
byte-for-byte and can be filled in or replaced deliberately by the project team.

## Delivery

```yaml
delivery:
  git:
    remote: origin            # the remote ax git pushes to; default origin
    default_branch: develop   # only when the remote records no HEAD
  deployment:
    targets:
      - id: web-preview
        environment: preview  # preview | development | staging | production
        provider: github-actions
        workflow: deploy-preview.yml
      - id: production
        environment: production
        provider: vercel
```

The whole section is optional and grants nothing. A declared `default_branch` that
disagrees with the remote's recorded HEAD makes Git delivery refuse rather than
choose. Target identifiers must be unique. A `github-actions` target must name its
workflow file. A production target can be declared, so a plan can say what it is,
and `ax deploy` denies it in every case. A provider without an AX adapter is denied
at plan time; only `github-actions` has one. Unknown fields are rejected, so a token
has nowhere to go. See [delivery](delivery.md).

## Safety and limitations

- Parsing is limited to 64 KiB; duplicate keys, aliases, unknown tags, multiple
  documents, and invalid UTF-8 files are rejected.
- Context paths cannot be absolute, URLs, or contain `.` / `..` segments. The CLI
  resolves symlinks and rejects references outside the project root. It checks
  file metadata only, never contents.
- No environment substitution, shell execution, network access, or credential
  fields are supported. Commands are opaque declarations and may still be
  dangerous: validity is not authorization or proof of safe execution.
- Resolution reads manifest and wrapper file names only. It never runs a wrapper,
  parses a build script, or verifies that a command exists on `PATH`.
- `limits.max_duration_seconds` is enforced per command by controlled quality
  execution. `limits.max_retries` continues to bound workflow failure transitions.
- Context checks describe the filesystem at validation time. A future reader
  must recheck containment and enforce tool policy at access time.
- `parseProject` and `loadProject` perform declaration validation only, because a
  profile may still supply commands. Use `resolveProject` for the authoritative
  check, and `checkContextFiles` for the separate reference check. The CLI runs
  all three in that order.
- Exit codes: 0 valid declaration/references, 1 validation failure, 2 usage error.
  Errors do not echo configuration values.

The authoritative contracts are `harness/schemas/project.schema.json` and
`harness/schemas/profile.schema.json` (JSON Schema draft-07). Regenerate the
TypeScript declarations with:

```sh
npm run generate:types --workspace @ax-harness/core
```

Schema implementation follows [Ajv's JSON Schema support](https://ajv.js.org/json-schema.html).
YAML parsing uses the [yaml document API](https://eemeli.org/yaml/).
