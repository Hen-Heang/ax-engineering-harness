# ax-engineering-harness — Claude Code workspace

Read the repository root [AGENTS.md](../AGENTS.md) first. It is the vendor-neutral
contract for this project. Then load only the task-relevant context from
`.ax/context/` and inspect the source before editing.

`.ax/context/` holds one optional document per project area — architecture, domain,
frontend, backend, database, testing, operations — with whichever of them this
project has written. They are starting points maintained by people, not a substitute
for reading the code: a document may be incomplete, may be out of date, and may say
`unknown` outright. Treat what it says as a claim to check against the repository,
and correct it when a task proves it wrong.

Profile: `harness-tooling` (Experimental)

## Session flow

1. Locate the requested feature and read its direct dependencies.
2. State a small plan when more than one file is involved.
3. Make the smallest compatible change.
4. Run the narrowest useful checks, then broader checks when justified.
5. Report changed files, actual commands and results, failures, and unrun checks.

Do not claim that an unrun check passed. Do not start unrelated agents, tools,
migrations, deployments, or database work merely because they are described here.

## Commands

Every AX command is prefixed `ax-`, so a command that belongs to this harness is
distinguishable from one belonging to the client or to anything else installed.

`/ax-task` is the default: it runs the whole cycle in order for one complete piece
of work. Reach for a single stage when that is all you want.

| Command | Purpose |
| --- | --- |
| `/ax-task` | Complete AX development cycle |
| `/ax-plan` | Create a bounded implementation plan |
| `/ax-dev` | Implement a requested change |
| `/ax-debug` | Diagnose and fix a bug |
| `/ax-review` | Review a code diff |
| `/ax-ui-review` | Review frontend/UI changes |
| `/ax-verify` | Run AX quality verification |

## Useful surfaces

- Rules: [base](rules/base-rule.md), [security](rules/security.md), [verification](rules/verification.md), and [UI](rules/ui.md).
- Roles: [investigator](agents/investigator.md), [planner](agents/planner.md), [developer](agents/developer.md), [backend](agents/backend.md), [frontend](agents/frontend.md), [reviewer](agents/reviewer.md), and [qa](agents/qa.md).
- Project metadata: [config/project.yaml](config/project.yaml).

These files are instructions for a human or an assistant. They do not grant
permissions by themselves; the Harness declaration and explicit user direction
remain authoritative, and an instruction is not an operating-system boundary.
