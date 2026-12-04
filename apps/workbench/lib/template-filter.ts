import type { TemplateSummary } from '@/lib/client/types';

/*
 * Searching and filtering the prompt templates, shared by the Prompt Library screen and
 * the template browser in the composers. Local and deterministic: no request, no model.
 */

export type TemplateSource = 'all' | 'built-in' | 'yours';

/** The phase a template without one is listed under. Not a lifecycle state. */
export const ANY_PHASE = 'any';
export const ANY_PHASE_TITLE = 'Any phase';

/** `error_log` → `error log`: a blank's name as a field label. */
export function inputLabel(name: string): string {
  return name.replace(/_+/g, ' ');
}

export interface TemplateFilter {
  query: string;
  phase: string;
  source: TemplateSource;
}

export const NO_FILTER: TemplateFilter = { query: '', phase: 'all', source: 'all' };

export function filterTemplates<T extends TemplateSummary>(templates: readonly T[], filter: TemplateFilter): T[] {
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  return templates.filter(template => {
    if (filter.phase !== 'all' && template.phase !== filter.phase) return false;
    if (filter.source === 'built-in' && !template.builtIn) return false;
    if (filter.source === 'yours' && template.builtIn) return false;
    if (words.length === 0) return true;
    const haystack = [
      template.title, template.id, template.description, template.skill ?? '', template.phase, template.phaseTitle,
      ...template.tags.map(tag => `#${tag}`), ...template.inputs,
    ].join(' ').toLowerCase();
    return words.every(word => haystack.includes(word));
  });
}

/** The phases present among the templates, as they first appear, with their display names. */
export function templatePhases(templates: readonly TemplateSummary[]): { id: string; title: string }[] {
  const seen = new Map<string, string>();
  for (const template of templates) if (!seen.has(template.phase)) seen.set(template.phase, template.phaseTitle);
  return [...seen].map(([id, title]) => ({ id, title }));
}

/** A short version label from the template's hash. */
export function versionLabel(hash: string): string {
  return hash.slice(0, 8);
}
