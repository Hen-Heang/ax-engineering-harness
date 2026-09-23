---
name: ax-verify
description: Run this project's declared quality pipeline through the AX CLI and report the real outcomes.
---

# AX verify

Use the project's declared pipeline rather than commands you remember.

1. Read `.ax/project.yaml` to see what this project declares.
2. Preview the pipeline:

   ```bash
   ax quality
   ```

   This runs nothing. It shows each stage, whether a command is configured, and where
   that command came from.

3. If the person asked for verification and the gates are appropriate to run:

   ```bash
   ax quality --execute
   ```

   This runs the declared commands. Ask first if that has not already been agreed —
   a test suite can touch a database, a port, or a network.

4. If AX is not installed or the project has no declaration, fall back to the project's
   own documented commands and say that is what you did.

## Reporting

Four outcomes, and they are not interchangeable:

- **passed** — it ran and succeeded.
- **failed** — it ran and did not succeed.
- **unavailable** — the command is not runnable here (not installed, unsupported form).
- **unrun** — nothing ran.

Never report unrun or unavailable as passed, and never summarize a mixed result as
"verified". Quote the failing output rather than describing it.
