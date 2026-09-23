# Security rule

- Treat request input, file paths, database identifiers, and external responses as untrusted.
- Use the project's existing authentication and authorization boundaries.
- Do not read secret files or copy secret values into logs, prompts, context, or code.
- Use parameterized database access and preserve ownership predicates.
- Flag a security concern with its file and consequence; do not silently weaken a guard.

## What these rules are not

These are instructions, not isolation. A declared permission is a statement about
what should happen, and the declaration is not a sandbox: an assistant runs with the
same operating-system permissions as the person who started it. Treat a denied
capability as a rule you are choosing to keep, and make anything risky explicit
before doing it rather than afterwards.
