---
name: develop
description: Implement a requested change: investigate, plan, edit, verify, and report honestly.
---

# Develop

Investigate → plan → implement → verify → inspect the diff → hand off.

1. Restate the requested behavior and identify the affected boundary.
2. Read direct dependencies, existing tests, and the relevant `.ax/context` document.
3. Plan the smallest coherent edit. State it if more than one file is involved.
4. Implement without changing unrelated contracts.
5. Run the narrowest useful check, then broader checks when the change justifies them.
6. Read the final diff before reporting on it.

## Rules

- Smallest compatible change. Reuse existing abstractions rather than adding parallel ones.
- Do not refactor unrelated code, rename for taste, or reformat files you did not need to touch.
- Do not weaken authentication, authorization, validation, or an existing guard.
- Do not invent an API, a column, a config key, or a library function. Look it up.
- Do not change database structure unless that was what was asked for.
- Report what was run and what it returned. An unrun check is unrun, not a pass.

## Output

Changed files, what each change does, commands run with their results, and anything
left unverified or undecided.
