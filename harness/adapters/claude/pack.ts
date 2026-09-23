import { projectAgents } from './agents.js';
import { baseRule, securityRule, uiRule, verificationRule } from './rules.js';
import { projectSkills } from './skills.js';

/**
 * The Claude workspace generated into an adopted project.
 *
 * This is an adapter, and it behaves like one. The vendor-neutral declaration in
 * `.ax/project.yaml` and the root `AGENTS.md` stay authoritative; every file here
 * points back at them rather than restating them, so a project cannot end up with
 * two versions of its own policy that disagree.
 *
 * It is deliberately a foundation rather than a copy of one team's private workflow.
 * A new repository gets the same kinds of entrypoints a mature workspace has, with
 * the project's own facts left in `.ax/context/` where a person fills them in.
 */

export interface ClaudePackFile {
  path: string;
  contents: string;
  note: string;
}

/**
 * The generated `.claude/CLAUDE.md`.
 *
 * Exported because migration has to recognise this exact text: a file it can
 * reproduce from the project's own name and profile is one AX wrote, and anything
 * else is somebody's own work and is left alone.
 */
export const claudeEntrypoint = (name: string, profile: string) => `# ${name} — Claude Code workspace

Read the repository root [AGENTS.md](../AGENTS.md) first. It is the vendor-neutral
contract for this project. Then load only the task-relevant context from
\`.ax/context/\` and inspect the source before editing.

\`.ax/context/\` holds one optional document per project area — architecture, domain,
frontend, backend, database, testing, operations — with whichever of them this
project has written. They are starting points maintained by people, not a substitute
for reading the code: a document may be incomplete, may be out of date, and may say
\`unknown\` outright. Treat what it says as a claim to check against the repository,
and correct it when a task proves it wrong.

Profile: \`${profile}\` (Experimental)

## Session flow

1. Locate the requested feature and read its direct dependencies.
2. State a small plan when more than one file is involved.
3. Make the smallest compatible change.
4. Run the narrowest useful checks, then broader checks when justified.
5. Report changed files, actual commands and results, failures, and unrun checks.

Do not claim that an unrun check passed. Do not start unrelated agents, tools,
migrations, deployments, or database work merely because they are described here.

## Commands

Every AX command is prefixed \`ax-\`, so a command that belongs to this harness is
distinguishable from one belonging to the client or to anything else installed.

\`/ax-task\` is the default: it runs the whole cycle in order for one complete piece
of work. Reach for a single stage when that is all you want.

| Command | Purpose |
| --- | --- |
| \`/ax-task\` | Complete AX development cycle |
| \`/ax-plan\` | Create a bounded implementation plan |
| \`/ax-dev\` | Implement a requested change |
| \`/ax-debug\` | Diagnose and fix a bug |
| \`/ax-review\` | Review a code diff |
| \`/ax-ui-review\` | Review frontend/UI changes |
| \`/ax-verify\` | Run AX quality verification |
| \`/ax-git\` | Branch, commit and push safely |
| \`/ax-pr\` | Prepare and create a pull request |
| \`/ax-deploy\` | Plan and start a permitted deployment |

\`/ax-task\` never delivers anything. Branching, committing, pushing, pull requests
and deployments happen only through \`/ax-git\`, \`/ax-pr\` and \`/ax-deploy\`, which call
the \`ax\` CLI: each previews first and acts only on a plan a person approved. Do not
run \`git commit\`, \`git push\`, \`gh pr create\` or a provider's deploy command directly;
if AX cannot do something, say so rather than doing it another way. Production
deployment is denied by AX policy.

## Useful surfaces

- Rules: [base](rules/base-rule.md), [security](rules/security.md), [verification](rules/verification.md), and [UI](rules/ui.md).
- Roles: [investigator](agents/investigator.md), [planner](agents/planner.md), [developer](agents/developer.md), [backend](agents/backend.md), [frontend](agents/frontend.md), [reviewer](agents/reviewer.md), and [qa](agents/qa.md).
- Project metadata: [config/project.yaml](config/project.yaml).

These files are instructions for a human or an assistant. They do not grant
permissions by themselves; the Harness declaration and explicit user direction
remain authoritative, and an instruction is not an operating-system boundary.
`;

const settings = `{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "permissions": {
    "allow": [
      "Bash(git status:*)",
      "Bash(git diff:*)",
      "Bash(git log:*)"
    ],
    "deny": [
      "Bash(git push --force*)",
      "Bash(git reset --hard*)",
      "Bash(git checkout -- *)",
      "Bash(git push:*)",
      "Bash(git commit:*)",
      "Bash(git rebase:*)",
      "Bash(git branch -D:*)",
      "Bash(gh pr create:*)",
      "Bash(gh pr merge:*)",
      "Bash(gh workflow run:*)",
      "Read(**/.env)",
      "Read(**/.env.*)",
      "Read(**/*.pem)",
      "Read(**/*.key)",
      "Read(**/*.p12)",
      "Read(**/*.pfx)",
      "Read(**/*.jks)",
      "Read(**/.ssh/**)",
      "Read(**/secrets/**)",
      "Read(**/credentials*)",
      "Read(**/id_rsa*)"
    ]
  }
}
`;

const projectConfig = (name: string, profile: string) => `# Generated by ax init. Keep project facts here; keep secrets out.
workspaceName: ${name}
profile: ${profile}
outputDir: .ax/work

# Add a short description and the conventions an assistant must know.
role: "Describe this repository and the people it serves."

# These are reminders for the Claude surface, not permission grants.
workflow:
  planBeforeEdit: true
  verifyAfterEdit: true
  reportUnrunChecks: true

# Add project-specific guides under .claude/docs/ and list them here.
guides: []
`;

const docsReadme = `# Project documentation

Put stable, project-specific guides here. Link them from \`.claude/config/project.yaml\`
and the relevant \`.ax/context\` file.

Do not copy secrets, credentials, or generated run output into this directory.
`;

/** Every file `ax init` proposes for the Claude workspace, in write order. */
export function claudePack(name: string, profile: string): ClaudePackFile[] {
  return [
    { path: '.claude/CLAUDE.md', contents: claudeEntrypoint(name, profile), note: 'Claude entrypoint' },
    { path: '.claude/settings.json', contents: settings, note: 'conservative Claude permissions' },
    { path: '.claude/config/project.yaml', contents: projectConfig(name, profile), note: 'workspace metadata' },
    { path: '.claude/rules/base-rule.md', contents: baseRule, note: 'shared engineering rules' },
    { path: '.claude/rules/security.md', contents: securityRule, note: 'security rules' },
    { path: '.claude/rules/verification.md', contents: verificationRule, note: 'verification rules' },
    { path: '.claude/rules/ui.md', contents: uiRule, note: 'UI and accessibility rules' },
    ...projectSkills,
    ...projectAgents,
    { path: '.claude/docs/README.md', contents: docsReadme, note: 'documentation index' },
    { path: '.claude/.gitignore', contents: 'work/\n', note: 'local Claude work output' },
  ];
}
