---
name: ax-task
description: Run a full AX development cycle for one request: investigate, plan, implement, verify, review, QA, hand off.
---

# AX task

The full cycle for one request, run in order. Each stage finishes before the next
begins; none of them runs in parallel with another.

> This is a staged procedure, not an autonomous loop. The human stays responsible for
> product, architectural, security, deployment, and business decisions. Stop and ask
> whenever the next step would make one of those for them.

## 1. Understand

Restate the request. Name what "done" means, and what is explicitly out of scope.
If the request is ambiguous in a way that changes the work, ask now rather than later.

## 2. Investigate

Read the relevant code, `.ax/context/`, and `AGENTS.md`. Find the boundary the
change belongs to. Do not read the whole repository; find the seam efficiently.

## 3. Classify

Say which areas are affected: backend, frontend, database, infrastructure, tests,
documentation. This decides which reviews matter at stage 7.

## 4. Plan

Follow `/ax-plan`. Produce the plan before editing. If the plan turns out larger
than the request implied, say so and let the human decide the scope.

## 5. Implement

Follow `/ax-dev`. Smallest compatible change. No unrelated refactors.

## 6. Verify

Follow `/ax-verify`. Run the gates this project declares. Record real outcomes.

## 7. Review

Follow `/ax-review` on the diff you produced, and `/ax-ui-review` as well if the
change touched the interface. Review your own diff as if someone else wrote it.

## 8. QA

Exercise the behavior that was asked for, including the failure paths. State what was
checked and what could not be checked here.

## 9. Hand off

Report in exactly this shape:

```text
Task:
Status:

Changed:
- file — what and why

Architecture impact:
- boundaries crossed, contracts touched, or "none"

Verification:
- command — passed / failed / unavailable / unrun

Review:
- findings, or "none above maintainability"

Risks:
- what could go wrong that the checks would not catch

Unverified:
- what was not run or not checked, and why

Human decisions needed:
- what only the human should decide, or "none"
```

Leave no section out. "None" is an answer; an omitted section reads as a claim.
