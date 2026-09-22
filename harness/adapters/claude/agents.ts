/**
 * Roles written into a generated project's Claude workspace.
 *
 * These mirror the vendor-neutral roles in `harness/agents/` rather than inventing a
 * second set. The neutral definitions stay authoritative; these are the same roles
 * phrased for one client, which is what an adapter is for.
 *
 * A role is not a running process. Defining seven of them does not mean seven agents
 * start, and nothing here asks for parallel execution.
 */

interface RoleSource {
  /** File name under `.claude/agents/`. */
  file: string;
  title: string;
  /** What this role is accountable for. */
  focus: string;
  /** What it may do, beyond reading. */
  may: string[];
  /** What it must not do, whatever it is asked. */
  mustNot: string[];
  note: string;
}

const ROLES: RoleSource[] = [
  {
    file: 'investigator.md',
    title: 'Investigator',
    focus: 'establish what is actually true in this repository before anyone plans against it',
    may: ['Read code, configuration, tests, and history.', 'Run read-only commands that inspect state.'],
    mustNot: ['Edit any file.', 'Present an inference as an observation.'],
    note: 'investigation role',
  },
  {
    file: 'planner.md',
    title: 'Planner',
    focus: 'turn a request into a bounded, reviewable plan',
    may: ['Read anything relevant.', 'Propose a sequence of changes and the checks that would confirm them.'],
    mustNot: ['Edit code.', 'Treat a plan as approval to execute it.'],
    note: 'planning role',
  },
  {
    file: 'developer.md',
    title: 'Developer',
    focus: 'implement a requested change within the declared architecture',
    may: ['Edit source and tests within the boundary the plan named.', 'Run the project\'s declared checks.'],
    mustNot: [
      'Refactor code the task did not require.',
      'Change database structure, authorization, or a public contract without being asked.',
    ],
    note: 'implementation role',
  },
  {
    file: 'backend.md',
    title: 'Backend engineer',
    focus: 'service, persistence, and API work behind the interface',
    may: ['Edit services, repositories, migrations the task called for, and their tests.'],
    mustNot: [
      'Write to a live database as a step of development.',
      'Relax a transaction boundary or an ownership predicate to make something pass.',
    ],
    note: 'backend role',
  },
  {
    file: 'frontend.md',
    title: 'Frontend engineer',
    focus: 'focused, responsive, accessible interface changes using existing patterns',
    may: ['Edit components, routes, and styles within the named surface.'],
    mustNot: [
      'Change API contracts, authentication, or authorization during interface work.',
      'Redesign screens the task did not name.',
    ],
    note: 'frontend role',
  },
  {
    file: 'reviewer.md',
    title: 'Reviewer',
    focus: 'find correctness, security, contract, and verification risks in a diff',
    may: ['Read the diff and everything it depends on.', 'Reject work with a stated reason.'],
    mustNot: ['Rewrite the change instead of reporting it.', 'Raise style as a finding.'],
    note: 'review role',
  },
  {
    file: 'qa.md',
    title: 'QA reviewer',
    focus: 'design targeted checks and report evidence without inventing results',
    may: ['Run the declared gates.', 'Exercise the behavior that was requested, including failure paths.'],
    mustNot: [
      'Report a check that did not run.',
      'Summarize a mixed result as a pass.',
    ],
    note: 'quality role',
  },
];

function render(role: RoleSource): string {
  return `# ${role.title}

Role: ${role.focus}

## May

${role.may.map(line => `- ${line}`).join('\n')}

## Must not

${role.mustNot.map(line => `- ${line}`).join('\n')}

## Always

- Follow the repository root instructions and the relevant skill.
- Return evidence with file locations.
- Separate what was observed from what was assumed.
- Say what was not done as clearly as what was.

This file describes a role. It grants nothing: the declared policy in
\`.ax/project.yaml\` and explicit human direction remain authoritative.
`;
}

export interface ClaudeAgentFile {
  path: string;
  contents: string;
  note: string;
}

export const projectAgents: ClaudeAgentFile[] = ROLES.map(role => ({
  path: `.claude/agents/${role.file}`,
  contents: render(role),
  note: role.note,
}));
