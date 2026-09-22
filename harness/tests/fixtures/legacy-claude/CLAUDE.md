# legacy-demo — Claude Code workspace

Read the repository root [AGENTS.md](../AGENTS.md) first. It is the vendor-neutral
contract for this project. Then load only the task-relevant context from
`.ax/context/` and inspect the source before editing.

Profile: `java-spring` (Experimental)

## Session flow

1. Locate the requested feature and read its direct dependencies.
2. State a small plan when more than one file is involved.
3. Make the smallest compatible change.
4. Run the narrowest useful checks, then broader checks when justified.
5. Report changed files, actual commands and results, failures, and unrun checks.

Do not claim that an unrun check passed. Do not start unrelated agents, tools,
migrations, deployments, or database work merely because they are described here.

## Commands

For one complete piece of work, `/ax-task` runs the whole cycle in order.
The individual stages are available on their own:

| Command | Use it for |
| --- | --- |
| `/dev-plan` | Turning a request into a bounded plan, changing nothing |
| `/develop` | Implementing a change |
| `/debug` | Diagnosing a failure before editing |
| `/code-review` | Reviewing a diff |
| `/ui-review` | Reviewing an interface change |
| `/verify` | Running this project's declared quality gates |

## Useful surfaces

- Rules: [base](rules/base-rule.md), [security](rules/security.md), [verification](rules/verification.md), and [UI](rules/ui.md).
- Roles: [investigator](agents/investigator.md), [planner](agents/planner.md), [developer](agents/developer.md), [backend](agents/backend.md), [frontend](agents/frontend.md), [reviewer](agents/reviewer.md), and [qa](agents/qa.md).
- Project metadata: [config/project.yaml](config/project.yaml).

These files are instructions for a human or an assistant. They do not grant
permissions by themselves; the Harness declaration and explicit user direction
remain authoritative, and an instruction is not an operating-system boundary.
