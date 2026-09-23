# Policies and capabilities (v1)

Implemented: the capability vocabulary, the role-to-capability matrix, the checks
that keep it consistent with the project schema, and enforcement at the AX
commands that act: `ax quality --execute` (`run_tests`), `ax git` (`create_branch`,
`commit_worktree`, `push_working_branch`), `ax pr` (`github_read`,
`create_pull_request`), `ax ci` (`read_ci`) and `ax deploy` (`preview_deploy`,
`staging_deploy`, and the denial of `production_deploy`).

This distinction matters more than anything else on this page. "Enforced" means an
AX command asks `authorize` before acting and refuses when the answer is not
`allowed`. It does not reach a tool used outside AX: `git push` or `gh pr merge`
typed into a shell is unaffected. Every other row is a declaration of intent and
must never be mistaken for a security boundary. `ax policy` prints, for every row,
which command enforces it or that nothing does.

## The point

AX engineering is about **controlled capability, not maximum autonomy**. Reads are
broad, writes are narrow and reviewed, and the five highest-impact capabilities are
available to nobody.

Print the live matrix from the definitions:

```sh
ax policy
```

## Capabilities

| Capability | Tool | Risk | Who holds it |
| --- | --- | --- | --- |
| `read_code` | codebase | low | every role |
| `read_docs` | docs | low | every role |
| `github_read` | github | low | every role |
| `database_metadata` | database | medium | Investigator, Backend Engineer, Database Reviewer |
| `run_tests` | codebase | medium | Investigator, both engineers, QA Reviewer |
| `edit_worktree` | codebase | medium | both engineers only |
| `create_branch` | codebase | medium | both engineers, the CLI |
| `commit_worktree` | codebase | medium | both engineers, the CLI |
| `push_working_branch` | codebase | medium | both engineers, the CLI |
| `read_ci` | github | low | both engineers, QA Reviewer, the CLI |
| `comment_issue_or_pr` | github | medium | engineers and reviewers |
| `create_pull_request` | github | high | both engineers, the CLI — **human approval required** |
| `preview_deploy` | none | medium | the CLI only |
| `staging_deploy` | none | high | the CLI only — **human approval required** |
| `database_write` | database | high | **denied to every role** |
| `direct_main_push` | github | high | **denied to every role** |
| `force_push` | github | high | **denied to every role** |
| `production_deploy` | none | high | **denied to every role** |
| `secrets_access` | none | high | **denied to every role** |

Two of eight roles can change a file. None can write a database, push to the
default branch, force push, deploy to production, or read a secret. Opening a pull
request and deploying to staging are permitted but require human approval, because
they ask other people to act or change a shared environment.

"The CLI" is the `human-cli` actor: a person running `ax` in their own checkout.
`create_branch` no longer means "branch and push": creating, committing and pushing
are three capabilities decided separately, and none of them implies a pull request.

## Approvals are bound to one plan

An approval names its capability, the person, an instant, and a **binding**: the
digest of the plan the person was shown. For `create_pull_request` the digest covers
repository, head, base, commit, title and body; for `staging_deploy`, target,
environment, provider, branch, commit and repository. `authorize` accepts an
approval only when its binding equals the digest of the request being decided, so an
approval cannot be replayed against another branch, commit, base or target. No
approval is stored. An approval never lifts a denial: `direct_main_push`,
`force_push` and `production_deploy` stay denied whatever is approved.

Limitation: `--approved-by` is a statement typed at the CLI. AX binds it and records
it, but cannot prove that a person rather than an assistant typed it. See
[delivery](delivery.md#trust-boundary-what-this-does-not-do).

## How the layers agree

The five denied capabilities use the **same identifiers** as the five permissions
`.ax/project.yaml` forces to `false`. A test asserts the two sets are identical, so
the policy vocabulary and the project contract cannot drift apart: adding a denial
in one place without the other fails the suite.

Each capability also names the project tool switch it depends on, so the tools a
role needs follow from its capabilities rather than being listed twice.

## Database operations

Implemented: the operation and environment vocabulary, the decision matrix, the
schema invariants that hold it in place, a deterministic evaluator, the tool-call
boundary that decides one proposed call, and the adapter check that compares the
declaration with this client's MCP configuration — all with tests.
**Not implemented: any database access at all.** There is no connector, no driver,
no credential handling, no statement builder, and no executor — so there is nothing
yet for this to permit. It is the safety contract written before the capability, in
that order deliberately.

Five operation categories, from least to most consequential:

| Operation | Covers |
| --- | --- |
| `metadata_read` | Structure only: tables, columns, indexes, constraints |
| `data_read` | Reading rows |
| `data_write` | Inserting, updating, or deleting rows |
| `schema_change` | Migrating structure |
| `destructive` | Dropping, truncating, or restoring over data that exists |

Four environments — `local`, `test`, `staging`, `production` — and one decision for
each of the twenty combinations: `allow`, `require_approval`, or `deny`.

| Operation | local | test | staging | production |
| --- | --- | --- | --- | --- |
| `metadata_read` | allow | allow | allow | allow |
| `data_read` | allow | allow | approval | approval |
| `data_write` | approval | approval | approval | **deny** |
| `schema_change` | approval | approval | approval | **deny** |
| `destructive` | approval † | approval † | **deny** | **deny** |

† Only against a target the project declared disposable. Disposability is a
precondition, never a grant: it does not turn an approval requirement into an
allowance.

Three of those are properties of the contract rather than of the data, enforced by
`harness/schemas/database-policy.schema.json` so that editing the matrix cannot
remove them:

- Production data writes, schema changes and destruction are `deny`. The schema
  refuses any other decision for them.
- A destructive rule that is not an outright denial must require a disposable target.
- No production target may be declared disposable, refused by the project schema.

### Failing closed

Every gap is a denial, not a fallback. An operation outside the five categories, a
target no declaration names, a target named twice, an environment outside the four,
and a combination the matrix has no rule for are each denied with that reason
stated. The loader additionally refuses a built-in matrix with a gap or a duplicate
at import time, so an incomplete matrix cannot ship and be discovered later by
someone wondering why a legitimate request never succeeds.

### It narrows; it never widens

The evaluator does not sit beside the capability policy above — it composes with it.
`metadata_read` is spent against `database_metadata`; **every other operation is
spent against `database_write`**, which v1 denies to every role. The project's own
`mode: metadata-only` narrows it again. So under v1 the only database operation any
role can reach is reading structure, and no row added to the matrix can change that.
A test asserts exactly this, and fails if either ceiling moves.

The consequence, stated plainly: `require_approval` is a decision the matrix can
return and a v1 declaration cannot reach, because the metadata-only ceiling refuses
those operations first. The approval binding below is therefore tested directly
rather than through the evaluator.

### Approval binding

An approval names an operation, a target, and that target's environment, and all
three are compared. An approval reviewed for reading rows from a staging replica
cannot be replayed to write to it, to read a different database, or to reach the same
name after somebody moved it to another environment. There is deliberately no
identifier that would let one approval stand for a category of actions, and one that
names nobody or carries no parsable instant does not count.

A future milestone that raises the metadata-only ceiling inherits this binding
unchanged: **a write approval must name the exact operation, target and environment
it covers**, and must be supplied per request. An approval that stands for a class of
actions, or one held in configuration rather than passed with the call, would be a
different mechanism and is not what `databaseApprovalCovers` implements.

### The tool-call boundary

Implemented and tested: `decideDatabaseToolCall` in
`harness/core/database/tool-call.ts`, the point of access the decision above
attaches to. It takes a tool call as `unknown` — a call arrives from a client, a
model, or a transport, so its shape is unverified until this module says otherwise —
and either recognises it from the project's own declaration or denies it.

Recognition is an allowlist, never an interpretation:

| Denied | Because |
| --- | --- |
| A value that is not a well-formed call, or carries an unknown field | A message this version does not understand is not one to act on |
| A server no `tools.database.mcp` binding names | Nothing declares what it reaches |
| A tool the binding does not list | Nothing declares what it does |
| A server or tool declared twice | Which one was meant is unknowable |
| An argument name the binding does not list | An absent list means no arguments |

**No argument value is read, parsed, matched, or classified**, and a test asserts
against the source that no SQL verb appears in it. That is deliberate. Telling from a
string whether a statement reads or writes requires understanding it; keyword or
regular-expression matching does not understand it, and a classifier that is wrong
once is worse than no access at all. Where a call cannot be recognised from the
declaration, it is refused rather than guessed.

What recognition produces — an operation and a target — is then handed to the
evaluator above, so the matrix, the metadata-only ceiling and the capability policy
all still decide. The schema pins a declared operation to `metadata_read`, so a
binding cannot route a row read, a write, a migration, or a destruction through a
tool call at all; a forged configuration that tries is still denied by the ceiling.

**Planned, not implemented:** anything that calls this. The harness has no MCP
client and is not in any client's call path, so the boundary constrains a caller that
asks it and nothing else. The only execution boundary the repository runs is
`executeQualityPlan`, which runs declared quality commands. Connectors, drivers,
credential handling, statement builders, backups and restore verification remain
unbuilt, and no part of the repository claims otherwise.

### Configuration mismatches

Implemented and tested: `inspectClaudeMcp` in `harness/adapters/claude/mcp.ts`
reads this repository's `.mcp.json` and `.claude/settings*.json` and compares them
with the declaration. `ax doctor` renders the result and **exits non-zero** when a
server a binding names is configured here while the declaration switches database
access off — a server awaiting approval counts, because approval is one click.

It reads names and switches only. A server entry routinely holds a connection string
or an API key, so the entry itself is never looked at, and a test asserts that no
fixture credential reaches the output. A configured server no binding names is
reported as unclassified rather than guessed at: AX cannot tell from a name what a
server reaches, and guessing from one would be the same mistake as guessing from a
statement.

Failing a check is the enforcement available to a tool outside the call path.
**Runtime enforcement of an MCP tool call is Planned**: nothing here can stop a
client from starting a server or calling its tools.

The contract is `harness/schemas/database-policy.schema.json`, the matrix is
`harness/policies/default/database-policy.json`, the evaluator is
`harness/core/database/evaluate.ts`, and the boundary is
`harness/core/database/tool-call.ts`.

## Rules the definitions encode

- Anything not listed for a role is denied. There is no implicit grant.
- A role may not claim a capability the policy denies to all agents; the registry
  refuses to load such a definition.
- Human approval is a property of the capability, not a per-role exception.
- v1 offers no way to enable a denied capability. It is not a default to override.

The contract is `harness/schemas/policy.schema.json`; the vocabulary is
`harness/policies/default/policy.json`.
