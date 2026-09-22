---
name: code-review
description: Review a diff for correctness, authorization, security, and data integrity first.
---

# Code review

Review the diff. Read the surrounding code that the diff depends on.

Priority order, highest first:

1. Correctness — does it do what it claims, including at the edges.
2. Authorization — can the wrong caller reach it.
3. Security — injection, secret handling, untrusted input, unsafe defaults.
4. Data integrity — constraints, uniqueness, partial writes, lost updates.
5. Concurrency and transactions — boundaries, isolation, retries.
6. API contracts — breaking changes to callers, serialized shapes, error codes.
7. Architecture — does it fit the boundaries this project already has.
8. Testing gaps — what could break without a test failing.
9. Maintainability — naming and structure, only where it genuinely obstructs.

## Every finding says

- **Location** — file and line.
- **Problem** — what is wrong.
- **Impact** — what happens because of it, and to whom.
- **Fix** — a concrete change, not a direction.

Do not produce style-only findings, restate what the code does, or pad a review to
look thorough. "No findings above maintainability" is a valid review.
