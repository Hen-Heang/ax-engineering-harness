import { createHash } from 'node:crypto';
import type { SkillDefinition } from '../../config/skill.generated.js';
import type { ConfigIssue } from '../../config/validate.js';
import { skillIds } from '../agents/registry.js';
import { workflowStateIds } from '../workflow/lifecycle.js';

/**
 * Prompt templates: reusable prompts whose fields are filled from a task.
 *
 * A template is Markdown with a small front matter block and `{{variable}}`
 * placeholders drawn from a fixed list. Rendering is pure: the caller supplies the
 * values, and a value it could not supply is reported as missing rather than
 * guessed. A prompt with a missing value must not be sent.
 *
 * Built-in templates are derived from the harness skill definitions, so a skill's
 * procedure and its prompt cannot drift apart.
 */

export const TEMPLATE_VARIABLES = [
  'task.title',
  'task.description',
  'task.acceptanceChecks',
  'task.phase',
  'project.name',
  'project.root',
  'project.instructions',
  'previous.result',
] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

export const MAX_TEMPLATE_BYTES = 32 * 1024;
const FIELDS = ['id', 'title', 'phase', 'skill', 'description'] as const;
const IDENTIFIER = /^[a-z][a-z0-9_-]{0,63}$/;
const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;
/** Rendered in place of a value that exists but is empty, so the prompt says so. */
export const EMPTY_VALUE = '(none recorded)';

export interface PromptTemplate {
  id: string;
  title: string;
  phase: string;
  skill: string | null;
  description: string;
  body: string;
  /** The full source, front matter included. */
  source: string;
  /** SHA-256 of the source. */
  hash: string;
  builtIn: boolean;
  variables: TemplateVariable[];
}

export type TemplateParse = { valid: true; template: PromptTemplate } | { valid: false; issues: ConfigIssue[] };

function issue(path: string, code: string, message: string): ConfigIssue {
  return { path, code, message };
}

export function templateHash(source: string): string {
  return createHash('sha256').update(source, 'utf8').digest('hex');
}

function variablesOf(body: string): { variables: TemplateVariable[]; unknown: string[] } {
  const known = new Set<string>(TEMPLATE_VARIABLES);
  const variables = new Set<TemplateVariable>();
  const unknown = new Set<string>();
  for (const match of body.matchAll(PLACEHOLDER)) {
    const name = match[1]!;
    if (known.has(name)) variables.add(name as TemplateVariable);
    else unknown.add(name);
  }
  return { variables: [...variables], unknown: [...unknown] };
}

/** Parses a template source. `builtIn` is set by the caller, never by the file. */
export function parseTemplate(source: string, builtIn = false): TemplateParse {
  if (typeof source !== 'string') return { valid: false, issues: [issue('/', 'template.type', 'A template is text.')] };
  if (Buffer.byteLength(source, 'utf8') > MAX_TEMPLATE_BYTES) {
    return { valid: false, issues: [issue('/', 'template.size', `A template is at most ${MAX_TEMPLATE_BYTES / 1024} KiB.`)] };
  }
  const text = source.replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  if (lines[0] !== '---') return { valid: false, issues: [issue('/', 'template.front_matter', 'A template starts with a "---" front matter block.')] };
  const end = lines.indexOf('---', 1);
  if (end === -1) return { valid: false, issues: [issue('/', 'template.front_matter', 'The front matter block is not closed with "---".')] };

  const issues: ConfigIssue[] = [];
  const fields: Partial<Record<(typeof FIELDS)[number], string>> = {};
  for (const [offset, line] of lines.slice(1, end).entries()) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    const match = /^([a-z]+):\s*(.*?)\s*$/.exec(line);
    const key = match?.[1] as (typeof FIELDS)[number] | undefined;
    if (!match || !key || !(FIELDS as readonly string[]).includes(key)) {
      issues.push(issue(`/front-matter/${offset + 1}`, 'template.field', `Unknown or malformed front matter line: "${line.slice(0, 80)}".`));
      continue;
    }
    if (fields[key] !== undefined) issues.push(issue(`/${key}`, 'template.duplicate', `"${key}" appears twice.`));
    fields[key] = match[2]!;
  }

  const body = lines.slice(end + 1).join('\n').trim();
  if (!fields.id || !IDENTIFIER.test(fields.id)) issues.push(issue('/id', 'template.id', 'id must be lowercase letters, digits, "-" or "_", starting with a letter.'));
  if (!fields.title || fields.title.length > 120) issues.push(issue('/title', 'template.title', 'title is required, at most 120 characters.'));
  if (!fields.phase || !workflowStateIds.includes(fields.phase)) issues.push(issue('/phase', 'template.phase', 'phase must be a lifecycle state.'));
  if (fields.skill !== undefined && fields.skill !== '' && !skillIds.includes(fields.skill)) {
    issues.push(issue('/skill', 'template.skill', `"${fields.skill}" is not a harness skill.`));
  }
  if ((fields.description ?? '').length > 320) issues.push(issue('/description', 'template.description', 'description is at most 320 characters.'));
  if (body === '') issues.push(issue('/body', 'template.body', 'The template has no prompt text.'));
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) issues.push(issue('/', 'template.control', 'Control characters are not allowed.'));
  const { variables, unknown } = variablesOf(body);
  for (const name of unknown) {
    issues.push(issue('/body', 'template.variable', `Unknown variable "{{${name}}}". Known: ${TEMPLATE_VARIABLES.join(', ')}.`));
  }
  if (issues.length) return { valid: false, issues };

  return {
    valid: true,
    template: {
      id: fields.id!,
      title: fields.title!,
      phase: fields.phase!,
      skill: fields.skill ? fields.skill : null,
      description: fields.description ?? '',
      body,
      source: text,
      hash: templateHash(text),
      builtIn,
      variables,
    },
  };
}

export type TemplateValues = Partial<Record<TemplateVariable, string>>;

export interface RenderedPrompt {
  text: string;
  /** Used by the template, but no value could be supplied. The prompt must not be sent. */
  missing: TemplateVariable[];
  /** Supplied, but empty; rendered as EMPTY_VALUE so the prompt says so. */
  empty: TemplateVariable[];
}

export function renderTemplate(template: Pick<PromptTemplate, 'body'>, values: TemplateValues): RenderedPrompt {
  const missing = new Set<TemplateVariable>();
  const empty = new Set<TemplateVariable>();
  const text = template.body.replace(PLACEHOLDER, (whole, raw: string) => {
    const name = raw as TemplateVariable;
    if (!(TEMPLATE_VARIABLES as readonly string[]).includes(name)) return whole;
    const value = values[name];
    if (value === undefined) {
      missing.add(name);
      return whole;
    }
    if (value.trim() === '') {
      empty.add(name);
      return EMPTY_VALUE;
    }
    return value;
  });
  return { text, missing: [...missing], empty: [...empty] };
}

/** The lifecycle state a skill's procedure belongs to. */
const SKILL_PHASE: Record<string, string> = {
  investigate: 'investigate',
  debug: 'investigate',
  'plan-feature': 'plan',
  'implement-feature': 'implement',
  test: 'verify',
  'backend-review': 'review',
  'frontend-review': 'review',
  'sql-review': 'review',
  'security-review': 'review',
  handoff: 'handoff',
};

function bullets(items: readonly string[]): string {
  return items.map(item => `- ${item}`).join('\n');
}

/** A built-in template generated from a skill definition. */
export function skillTemplate(skill: SkillDefinition): PromptTemplate {
  const phase = SKILL_PHASE[skill.id] ?? 'investigate';
  const source = [
    '---',
    `id: ${skill.id}`,
    `title: ${skill.name}`,
    `phase: ${phase}`,
    `skill: ${skill.id}`,
    `description: ${skill.purpose.replace(/\s+/g, ' ').slice(0, 320)}`,
    '---',
    'You are working on one task in the repository at {{project.root}} (project "{{project.name}}").',
    '',
    'Task: {{task.title}}',
    '{{task.description}}',
    '',
    'Acceptance checks recorded so far:',
    '{{task.acceptanceChecks}}',
    '',
    'Read these project instructions first: {{project.instructions}}',
    'Previous accepted result for this task: {{previous.result}}',
    '',
    `Follow the "${skill.name}" procedure:`,
    ...skill.steps.map((step, index) => `${index + 1}. ${step}`),
    '',
    'Produce:',
    bullets(skill.outputs),
    '',
    'Before finishing, check:',
    bullets(skill.verification),
    '',
    'Stop and say so instead of continuing when:',
    bullets(skill.escalation),
    '',
    'Rules: cite files and symbols for every claim. Mark what you verified and what you inferred. Never say a check passed unless you ran it in this session. Do not read secrets, and do not commit, push, deploy or write to a database.',
  ].join('\n');
  const parsed = parseTemplate(source, true);
  if (!parsed.valid) throw new Error(`Built-in template for skill "${skill.id}" is invalid: ${parsed.issues.map(i => i.message).join('; ')}`);
  return parsed.template;
}
