/**
 * Standing rules written into a generated project's Claude workspace.
 *
 * These are instructions to a reader, not enforcement. Nothing in a Markdown file
 * stops a tool call; what stops a tool call is the declared policy, the client's own
 * permission prompts, and the operating system. The rules are worth writing anyway,
 * for the same reason a code review checklist is worth writing — but they are worded
 * so that nobody mistakes them for a sandbox.
 */

export const baseRule = `# Base rule

- Read existing instructions and the smallest relevant code surface first.
- Preserve public behavior, data contracts, authorization, and local conventions.
- Prefer a focused patch over a broad refactor.
- Reuse existing components, helpers, and types before creating new ones.
- Never expose credentials, tokens, private keys, or real environment values.
- Never commit, push, deploy, migrate, or write a database without explicit direction.
- Keep facts in project context documents instead of inventing assumptions.
- Say what was not done, not only what was. Silence reads as completion.
`;

export const securityRule = `# Security rule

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
`;

export const verificationRule = `# Verification rule

- Run the smallest relevant check first, then the declared build or full suite when needed.
- A command being available is not evidence that it passed.
- Distinguish passed, failed, unavailable, and unrun checks in reports. Unrun is not a pass.
- Quote the command that was run and what it returned, rather than summarizing it as "works".
- For UI work, inspect loading, empty, error, keyboard, and responsive states.
- For data work, verify both successful and rejected paths without using a shared database.
`;

export const uiRule = `# UI rule

- Preserve the existing product language, visual system, and interaction patterns.
- Inspect the target page and its direct components before changing shared UI.
- Reuse existing components, tokens, icons, typography, and loading/error states.
- Design mobile-first and check at approximately 375px, 768px, 1024px, and 1440px.
- Keep keyboard navigation, visible focus, semantic labels, accessible names, and readable contrast.
- Keep touch targets usable and prevent accidental horizontal overflow.
- Treat loading, empty, error, unauthorized, and populated states as part of the UI.
- Keep animation subtle and useful. Do not add visual noise, broad redesigns, or dependencies for simple effects.
- Do not change API contracts, authentication, authorization, or database behavior during a UI-only task.
`;
