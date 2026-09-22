import { stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { getProfile, profileIds } from '../profiles/registry.js';
import { confirmProfile, type ConfirmationReport } from '../profiles/confirm.js';
import { currentPlatform, resolveRunner, type BuildSystemId } from '../buildsystem/detect.js';
import { detectCommands } from '../capability/detect.js';
import { discoverInventory, type InventoryArea, type ProjectInventory } from '../inventory/discover.js';
import type { ProfileDefinition } from '../../config/profile.generated.js';

/**
 * Proposing an adoption, without performing one.
 *
 * Planning and writing are separate here for the same reason they are separate in
 * the quality pipeline: a person should be able to see exactly what would be created
 * before anything is. This module only reads. It runs nothing, never scans a tree
 * recursively, and reads manifests under a byte ceiling without interpreting them —
 * a `package.json` is parsed to list script *names*, and no build file is evaluated.
 *
 * The declaration it proposes comes from two sources: what the chosen profile can
 * supply, and what the project's own manifest says it can run. Both matter. A
 * declaration built from the profile alone would switch off tests in a repository
 * that plainly has them, leaving the doctor to report an omission this generator had
 * just created. A generated file must describe the project, not only the profile.
 *
 * It also inventories the project's areas — frontend, backend, database, tests,
 * operations, and the shape of the repository itself — and proposes a context
 * starter for each area something was actually found for. The starter carries the
 * evidence and the paths behind it, so the person filling it in begins from what is
 * there rather than from a blank page. Discovery establishes layout and nothing
 * else; what the software is *for* stays a question for a person to answer, and the
 * starters say so.
 *
 * Everything proposed validates and resolves on the first try, because a template
 * that fails validation would make a schema error somebody's first experience of the
 * harness.
 */

/** Manifest names that identify a build system, checked at the selected root only. */
const MANIFESTS: { file: string; buildSystem: BuildSystemId }[] = [
  { file: 'pom.xml', buildSystem: 'maven' },
  { file: 'build.gradle', buildSystem: 'gradle' },
  { file: 'build.gradle.kts', buildSystem: 'gradle' },
  { file: 'settings.gradle', buildSystem: 'gradle' },
  { file: 'settings.gradle.kts', buildSystem: 'gradle' },
  { file: 'package.json', buildSystem: 'node' },
];

/** Quality gate each command slot satisfies, so a profile's commands decide the gates. */
const SLOT_GATES: Record<string, string> = {
  build: 'build',
  lint: 'lint',
  typecheck: 'typecheck',
  test: 'tests',
  integration_test: 'integration_tests',
  security: 'security',
};

const GATES = [
  'build', 'lint', 'typecheck', 'tests', 'integration_tests', 'security',
] as const;

export interface Detection {
  /** Manifest files found at the root. Names only; contents are never read. */
  manifests: string[];
  buildSystems: BuildSystemId[];
}

export type PlannedFileStatus = 'create' | 'exists';

export interface PlannedFile {
  /** Path relative to the project root, using forward slashes. */
  path: string;
  status: PlannedFileStatus;
  contents: string;
  /** Why this file is proposed, or why it is being left alone. */
  note?: string;
}

export interface InitPlan {
  root: string;
  name: string | null;
  detection: Detection;
  profile: { id: string; source: 'detected' | 'chosen' } | null;
  /** Candidate profiles when detection could not settle on one. */
  candidates: string[];
  /** What was looked for to tell candidate profiles apart, and what was found. */
  confirmations: ConfirmationReport[];
  /**
   * The project's areas, with the evidence behind each one. Present even when the
   * adoption is blocked, because a person deciding how to unblock it benefits from
   * seeing what is actually here.
   */
  inventory: ProjectInventory;
  files: PlannedFile[];
  /** Observations worth stating that do not prevent an adoption. */
  notes: string[];
  /** Reasons nothing can be proposed. A non-empty list means files is empty. */
  blockers: string[];
}

async function exists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** Reads manifest names at one root. Never recursive, and never opens a manifest. */
export async function detectStack(root: string): Promise<Detection> {
  const manifests: string[] = [];
  const buildSystems = new Set<BuildSystemId>();
  for (const entry of MANIFESTS) {
    if (await exists(join(root, entry.file))) {
      manifests.push(entry.file);
      buildSystems.add(entry.buildSystem);
    }
  }
  return { manifests, buildSystems: [...buildSystems] };
}

/**
 * Profiles that could plausibly serve a detected build system.
 *
 * `harness-tooling` is deliberately excluded: it describes this repository's own
 * workspace, so recommending it for someone else's Node project would be wrong.
 */
function candidatesFor(buildSystem: BuildSystemId): string[] {
  return profileIds.filter(id => {
    if (id === 'harness-tooling') return false;
    const profile = getProfile(id);
    return profile?.buildSystems !== undefined && buildSystem in profile.buildSystems;
  });
}

/** Turns a directory name into a declarable project name, or null if it cannot. */
export function toProjectName(directory: string): string | null {
  const candidate = basename(directory)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return /^[a-z][a-z0-9-]{0,63}$/.test(candidate) ? candidate : null;
}

/**
 * The platform-correct runner for a build system, so a generated Maven command uses
 * the wrapper this checkout actually has rather than assuming `mvn` is on PATH.
 */
async function runnerFor(
  profile: ProfileDefinition,
  buildSystem: BuildSystemId,
  root: string,
): Promise<string | undefined> {
  const declared = profile.buildSystems?.[buildSystem];
  if (!declared) return undefined;
  return (await resolveRunner(declared, root, currentPlatform())).command;
}

/** The gates a profile supplies a command for, under one build system. */
function supportedGates(profile: ProfileDefinition, buildSystem: BuildSystemId): Set<string> {
  const commands = profile.buildSystems?.[buildSystem]?.commands ?? {};
  const gates = new Set<string>();
  for (const slot of Object.keys(commands)) {
    const gate = SLOT_GATES[slot];
    if (gate) gates.add(gate);
  }
  return gates;
}

function declaration(
  name: string,
  profileId: string,
  gates: Set<string>,
  context: string[],
  commands: Partial<Record<string, string>>,
): string {
  const contextLines = context.length > 0
    ? context.map(key => `  ${key}: .ax/context/${key}.md`).join('\n')
    : '  {}';
  const qualityLines = GATES.map(gate => `  ${gate}: ${gates.has(gate)}`).join('\n');
  const entries = Object.entries(commands).filter(([, value]) => value !== undefined);
  const commandLines = entries.length > 0
    ? entries.map(([slot, value]) => `  ${slot}: ${value}`).join('\n')
    : '  {}';

  return `# Generated by ax init. Review every line before relying on it.
#
# A gate is enabled when either this project or its profile supplies a command for
# it. Commands listed below were read from this project's own manifest and always
# win over the profile's defaults. Enable another gate by declaring its command here
# too; a gate with no command is refused by validation rather than silently skipped.
#
# Every context reference is optional, and every one listed below points at a
# starter this adoption also proposed. Nothing reads these documents automatically
# and nothing enforces them; they are there for whoever, or whatever, works on this
# next. Remove a key you do not want, and add one for an area discovery missed.
schemaVersion: 1
project:
  name: ${name}
  mode: single-repo
  profile: ${profileId}
context:
${contextLines}
commands:
${commandLines}
tools:
  codebase:
    enabled: true
  docs:
    enabled: true
  github:
    enabled: false
  database:
    enabled: false
    mode: metadata-only
permissions:
  direct_main_push: false
  force_push: false
  production_deploy: false
  database_write: false
  secrets_access: false
quality:
${qualityLines}
  review: true
  eval: false
  human_approval: true
limits:
  max_retries: 2
  max_duration_seconds: 600
`;
}

/**
 * A context starter for one area, carrying the evidence discovery found.
 *
 * The evidence is written down as something to verify rather than as something
 * established, and every line of it names a path the reader can open. An area
 * nothing was found for says so, and lists what was looked for, because "unknown,
 * and here is where I looked" is a fact while an empty section is not.
 */
function contextTemplate(area: InventoryArea, name: string): string {
  const evidence = area.findings.length > 0
    ? area.findings
      .map(finding => `- ${finding.summary} — \`${finding.paths.join('`, `')}\``)
      .join('\n')
    : `- Nothing was found for this area. Looked for: ${area.looked.join(', ') || 'nothing'}.`;

  return `# ${area.title} — ${name}

<!--
  Started by ax init. ${area.scope}

  Everything under "What discovery found" is evidence of layout, gathered from file
  and manifest names alone. None of it was verified by running anything, and none of
  it establishes what this software is for. Check each line, correct what is wrong,
  and delete what turns out not to matter.

  Then answer the questions below from the repository itself. An unanswered prompt
  left in place is worse than an empty file, because it reads as though the question
  was considered. Where something matters but you could not establish it, write it
  down as unknown rather than guessing:

      - Retention policy: **unknown** — not found in code or docs; ask the team.
-->

## What discovery found

${evidence}

## What discovery could not answer

${area.asks.map(line => `- ${line}`).join('\n')}
`;
}

const AGENTS_TEMPLATE = (name: string, profileId: string) => `# ${name} — repository instructions

<!-- Generated by ax init. Merge into your own AGENTS.md by hand. -->

## Scope

- Describe what this repository is and what must be preserved.

## Architecture

- Record the decisions that constrain how changes are made here.
- Profile: \`${profileId}\`. Stack assumptions belong to the profile, not here.

## Verification

- State which commands must pass before a change is proposed.
- Report failed or unrun checks honestly. An unrun check is not a pass.

## Boundaries

- Name anything that requires human approval, and anything denied outright.
`;

/**
 * A vendor surface an adoption may also write, such as a client's own workspace.
 *
 * Core takes these as an argument rather than importing one, because core owns the
 * declaration and a particular assistant's workspace is an adapter's business. The
 * files it returns go through the same planning and the same refusal to overwrite as
 * everything else; an adapter gets no privileged write path.
 */
export type AdapterPack = (name: string, profile: string) => {
  path: string;
  contents: string;
  note: string;
}[];

export interface InitOptions {
  root: string;
  /** Explicit profile, which overrides detection. */
  profile?: string;
  /** Explicit project name, for a directory whose name cannot be used. */
  name?: string;
  /** Vendor workspaces to generate alongside the declaration. */
  packs?: readonly AdapterPack[];
}

/** Produces the plan `ax init` would apply. Reads only; creates nothing. */
export async function planInit(options: InitOptions): Promise<InitPlan> {
  const { root } = options;
  const detection = await detectStack(root);
  const name = options.name ?? toProjectName(root);
  /*
   * Inventoried before anything can block, so a preview that cannot propose an
   * adoption still tells the person what is actually in their repository. That is
   * usually what they need in order to resolve the blocker.
   */
  const inventory = await discoverInventory(root);

  const plan: InitPlan = {
    root,
    name,
    detection,
    profile: null,
    candidates: [],
    confirmations: [],
    inventory,
    files: [],
    notes: [],
    blockers: [],
  };

  if (name === null) {
    plan.blockers.push('The directory name cannot be used as a project name. Pass --name to choose one.');
  } else if (!/^[a-z][a-z0-9-]{0,63}$/.test(name)) {
    plan.blockers.push(`"${name}" is not a valid project name: lowercase letters, digits, and hyphens only.`);
  }

  let profile: ProfileDefinition | undefined;
  if (options.profile) {
    profile = getProfile(options.profile);
    if (!profile) {
      plan.blockers.push(`Unknown profile "${options.profile}". Known profiles: ${profileIds.join(', ')}.`);
    } else {
      plan.profile = { id: profile.id, source: 'chosen' };
      /*
       * A chosen profile is a decision somebody made, so a missing signal is
       * reported rather than acted on. Saying nothing would hide the one case where
       * the choice is probably a typo.
       */
      const [only] = detection.buildSystems;
      if (only && detection.buildSystems.length === 1) {
        const report = await confirmProfile(profile, only, root);
        plan.confirmations.push(report);
        if (report.status === 'unconfirmed') {
          plan.notes.push(
            `Nothing at this root confirms "${profile.id}" (looked for ${report.looked.join(', ')}). ` +
            'It was chosen explicitly, so it is being used anyway.',
          );
        }
      }
    }
  } else if (detection.buildSystems.length === 0) {
    plan.blockers.push('No build manifest was found at this root, so no profile can be recommended.');
  } else if (detection.buildSystems.length > 1) {
    plan.candidates = [...new Set(detection.buildSystems.flatMap(candidatesFor))];
    plan.blockers.push(
      `Several build systems are present (${detection.buildSystems.join(', ')}). ` +
      'Choose one with --profile rather than having one picked for you.',
    );
  } else {
    const [buildSystem] = detection.buildSystems;
    const candidates = buildSystem ? candidatesFor(buildSystem) : [];
    plan.candidates = candidates;

    /*
     * A manifest says which build system a project uses, and for Maven or Gradle that
     * settles it. For Node it does not: every Node repository has a package.json, so
     * a profile that serves Node must show something that actually distinguishes it
     * before being recommended. What counts as a signal is profile data, so this
     * stays free of any particular stack.
     */
    if (buildSystem) {
      for (const id of candidates) {
        const candidate = getProfile(id);
        if (candidate) plan.confirmations.push(await confirmProfile(candidate, buildSystem, root));
      }
    }
    const viable = plan.confirmations.filter(report => report.status !== 'unconfirmed');

    if (candidates.length === 0) {
      plan.blockers.push(`No profile serves ${buildSystem}.`);
    } else if (viable.length === 1 && viable[0]) {
      profile = getProfile(viable[0].profile);
      if (profile) plan.profile = { id: profile.id, source: 'detected' };
    } else if (viable.length === 0) {
      const looked = [...new Set(plan.confirmations.flatMap(report => report.looked))];
      plan.blockers.push(
        `A ${buildSystem} manifest is present, but nothing here identifies which profile serves it. ` +
        `Looked for: ${looked.join(', ') || 'nothing'}. ` +
        `Choose one with --profile (candidates: ${candidates.join(', ')}).`,
      );
    } else {
      plan.blockers.push(
        `More than one profile serves ${buildSystem} (${viable.map(report => report.profile).join(', ')}). ` +
        'Choose one with --profile.',
      );
    }
  }

  if (profile?.areas) {
    plan.blockers.push(
      `"${profile.id}" composes several build roots, which cannot be generated from one directory. ` +
      'Declare its areas by hand.',
    );
  }

  if (plan.blockers.length > 0 || !profile || name === null) return plan;

  const [buildSystem] = detection.buildSystems;
  const gates = buildSystem ? supportedGates(profile, buildSystem) : new Set<string>();

  /*
   * What the project itself says it can do. A declaration built from the profile
   * alone under-reports the project — it would switch off tests in a repository with
   * a test script, and the doctor would then have to point out the omission the
   * generator had just created.
   */
  const runner = buildSystem ? await runnerFor(profile, buildSystem, root) : undefined;
  const detected = await detectCommands({
    root,
    buildSystem,
    ...(runner ? { runner } : {}),
  });
  for (const [slot, command] of Object.entries(detected)) {
    if (!command) continue;
    const gate = SLOT_GATES[slot];
    if (gate) gates.add(gate);
  }

  /*
   * A starter is proposed for every area discovery found something for, plus the
   * three every adoption has always written.
   *
   * Architecture, domain and database stay unconditional because they are the
   * questions no file layout answers and every reader eventually needs: what this
   * system is, what its words mean, and what it keeps. The other four are
   * evidence-led — generating a frontend starter for a project with no frontend
   * would produce a document whose only honest content is that it does not apply,
   * and seven such files would teach a person to skip the directory.
   */
  const always = new Set(['architecture', 'domain', 'database']);
  const areas = inventory.areas.filter(area => area.status === 'found' || always.has(area.id));
  const contextKeys = areas.map(area => area.id);
  const fromProject = Object.values(detected).filter(Boolean).length;

  const proposed: { path: string; contents: string; note?: string }[] = [
    {
      path: '.ax/project.yaml',
      contents: declaration(name, profile.id, gates, contextKeys, detected),
      note: `${gates.size} gate(s) enabled; ${fromProject} command(s) read from this project`,
    },
    {
      /*
       * Executing gates writes a run record under .ax/runs/, which is local evidence
       * about one machine at one moment and does not belong in anyone's history. The
       * rule is kept inside .ax rather than appended to the project's own .gitignore,
       * because init must never modify a file the project already owns.
       */
      path: '.ax/.gitignore',
      contents: '# Run records are local evidence, not repository content.\nruns/\n',
      note: 'keeps recorded runs out of the project history',
    },
    ...areas.map(area => ({
      path: `.ax/context/${area.id}.md`,
      contents: contextTemplate(area, name),
      note: area.status === 'found'
        ? `starter; ${area.findings.length} finding(s) to verify`
        : 'starter; discovery found nothing, so this is yours to answer',
    })),
    {
      path: 'AGENTS.md',
      contents: AGENTS_TEMPLATE(name, profile.id),
      note: 'repository instructions',
    },
    /*
     * Core supplies no default. Which assistant's workspace to generate is a
     * composition decision, and making it here would put a vendor import inside the
     * module that owns the vendor-neutral declaration.
     */
    ...(options.packs ?? []).flatMap(pack => pack(name, profile.id)),
  ];

  for (const file of proposed) {
    const present = await exists(join(root, file.path));
    if (!present) {
      plan.files.push({ path: file.path, status: 'create', contents: file.contents, ...(file.note ? { note: file.note } : {}) });
      continue;
    }
    /*
     * Something is already here. It is left exactly as it is, and for AGENTS.md —
     * the one file most likely to hold work nobody wants merged automatically — a
     * template is offered alongside it instead. Merging is a judgement, not a
     * transformation.
     */
    plan.files.push({
      path: file.path,
      status: 'exists',
      contents: file.contents,
      note: 'already present; left untouched',
    });
    if (file.path === 'AGENTS.md') {
      const templatePath = '.ax/AGENTS.template.md';
      if (!(await exists(join(root, templatePath)))) {
        plan.files.push({
          path: templatePath,
          status: 'create',
          contents: file.contents,
          note: 'AGENTS.md exists, so this is written beside it for you to merge by hand',
        });
      }
    }
  }

  return plan;
}
