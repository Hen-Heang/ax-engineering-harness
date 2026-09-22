---
name: dev-plan
description: Turn a request into a bounded implementation plan. Inspects code and writes no changes.
---

# Dev plan

Produce a plan. Change nothing.

1. Restate the request in one sentence, and name what would make it done.
2. Inspect the code that the request touches, and its direct dependencies.
3. Identify the boundaries affected: modules, APIs, database, authorization, UI.
4. Identify the contracts that must stay stable, and say why each one matters.
5. Identify the tests that already cover this area, and the ones that do not exist.
6. Identify the risks, and anything that needs a human decision.

## Output

- Goal, in one sentence.
- Files or boundaries to change, each with a reason.
- Behavior to preserve.
- Checks to run afterwards, named as commands.
- Open questions for the human, or "none".

A plan is not permission. It does not authorize edits, migrations, deployments, or
tool access, and producing one does not begin the work.
