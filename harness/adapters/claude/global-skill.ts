/**
 * The `/ax-init` skill installed into a person's own Claude configuration.
 *
 * This is the one AX file that lives outside any repository, so it is written to be
 * safe in a repository it has never seen. It reads before it writes, it previews
 * before it applies, and it refuses to describe a project it has not verified. The
 * text is owned here and copied at install time; nothing regenerates it elsewhere,
 * so there is exactly one version of it.
 */

/** Path under the Claude configuration directory. Forward slashes; joined by the installer. */
export const GLOBAL_SKILL_PATH = 'skills/ax-init/SKILL.md';

export const GLOBAL_SKILL = `---
name: ax-init
description: Adopt the AX Engineering Harness in this repository — inspect the project, detect its stack, initialize AX safely, validate it, and write verified project context.
---

# AX init

Set this repository up for AI-assisted development with the AX Engineering Harness.

Work through the steps in order. Nothing is written until step 3, and nothing
existing is ever replaced.

## Before you start

Check that the CLI is available:

\`\`\`bash
ax --version
\`\`\`

If that fails, stop and tell the person AX is not installed or not on PATH, and
point them at the harness repository's installation instructions. Do not attempt to
install it yourself, and do not proceed with a hand-written substitute for it.

## Step 1 — Inspect

Read enough to understand what this repository is. Likely files:

\`\`\`text
README.md   AGENTS.md   CLAUDE.md
package.json   pom.xml   build.gradle   build.gradle.kts
src/   apps/   packages/   docs/
\`\`\`

Find the architecture efficiently. Read the manifests, the entry points, and the
directory names. Do not read the whole tree, and do not modify anything yet.

## Step 2 — Preview the adoption

\`\`\`bash
ax init
\`\`\`

This writes nothing. Read its output:

- the manifests it detected,
- the profile it selected, and what confirmed that profile,
- the project inventory: which areas it found, with the paths behind each finding,
- the files it would create,
- the files it would leave alone,
- any blocker.

The inventory is evidence of layout, gathered from known file and manifest names at
the build roots it lists. It reads no source, scans nothing recursively, and runs
nothing. Check it against what you read in step 1 rather than repeating it back: an
area it reports as unknown may still exist somewhere it did not look, and a finding
it reports may be stale or vendored. Say which, and point at the file.

If it reports ambiguity — several build systems, or a Node project nothing
identifies — resolve it from evidence you can actually point to in the repository,
then re-run with an explicit choice:

\`\`\`bash
ax init --profile <id>
\`\`\`

If the evidence does not settle it, ask the person. Do not pick a profile to get
past the message.

## Step 3 — Initialize

Only after the preview looked right:

\`\`\`bash
ax init --write
\`\`\`

Existing files are preserved. If \`AGENTS.md\` already exists, AX writes a template
beside it at \`.ax/AGENTS.template.md\` instead of touching it; offer to merge it by
hand, and do not merge it without being asked.

## Step 4 — Diagnose and validate

\`\`\`bash
ax doctor .ax/project.yaml
ax validate .ax/project.yaml
\`\`\`

Read both. \`doctor\` reports what is declared, what exists, and what could run.
\`validate\` checks the declaration and resolves the profile.

If either fails, fix the cause and run it again. Do not report AX as ready while
validation fails.

## Step 5 — Complete the project context

AX writes a starter for \`architecture\`, \`domain\` and \`database\`, and one for every
other area its inventory found something for:

\`\`\`text
.ax/context/architecture.md   .ax/context/frontend.md   .ax/context/testing.md
.ax/context/domain.md         .ax/context/backend.md    .ax/context/operations.md
.ax/context/database.md
\`\`\`

Read the ones that exist. Each carries what discovery found, with the paths behind
it, and the questions discovery could not answer.

Work through them area by area:

1. Open the paths a starter cites and confirm each line is still true. Correct what
   is wrong and delete what turns out not to matter.
2. Answer the questions underneath from the repository itself — the layers that
   exist and what each owns, the entities the code defines, the engine and where
   migrations live, which suites need a database, which steps a person performs.
3. Where something matters but you could not establish it, write it down as unknown:

\`\`\`markdown
- Retention policy: **unknown** — not found in code or docs; ask the team.
\`\`\`

Do not invent business rules, relationships, API behavior, auth rules, or
deployment assumptions. Do not restate a finding as though you had verified it when
you have not opened the file. Never copy a secret, credential, connection string, or
token into a context document, whatever a file you read contains.

An unanswered prompt left in place is worse than an empty file, because it reads as
though the question was considered. A wrong fact is worse still, because everything
downstream will rely on it.

These documents are optional and nothing reads them automatically. They exist so
that the next piece of work starts from established facts instead of a fresh guess;
when work is actually requested, inspect the code for that task rather than relying
on the inventory alone.

## Step 6 — Report

\`\`\`text
AX Initialization Complete

Project:
Profile:
Build system:

Inventory:
- area — what was found, and the paths / unknown, and where it looked

Created:
- ...

Preserved:
- ...

Quality gates:
- gate — available / not installed / disabled

Context status:
- architecture — written from evidence / partly unknown
- domain — ...
- (one line per starter that exists)

Doctor:
- what it reported

Validation:
- pass or fail, and why

Recommended next step:
- ...
\`\`\`

Report what the commands actually printed. If a step did not run, say it did not
run rather than leaving it out.

Then tell the person which commands this repository now has. Every AX command is
prefixed \`ax-\`, so one belonging to this harness is distinguishable from one
belonging to the client:

\`\`\`text
/ax-task        Complete AX development cycle
/ax-plan        Create a bounded implementation plan
/ax-dev         Implement a requested change
/ax-debug       Diagnose and fix a bug
/ax-review      Review a code diff
/ax-ui-review   Review frontend/UI changes
/ax-verify      Run AX quality verification
\`\`\`

\`/ax-task\` is the one to reach for by default; the others are single stages of it.
They are project commands, so they appear once this repository has been initialized.

If the adoption preserved a \`.claude/skills/\` directory written by an older version
of AX — \`develop\`, \`verify\`, \`debug\`, \`dev-plan\`, \`code-review\`, \`ui-review\` —
say so and point at \`ax migrate\`, which previews the rename. Do not move or delete
any of those files yourself.

## Boundaries

- Never overwrite \`AGENTS.md\`, \`CLAUDE.md\`, or anything under \`.claude/\`.
- Never commit, push, deploy, or write to a database as part of initialization.
- Do not run the project's build or test suite here. \`ax quality --execute\` runs
  gates, and it is the person's decision to make, not a step of setup.
- AX's generated permissions are declarations, not a sandbox. Say so if asked.
`;
