'use client';

import { useId, useState, type KeyboardEvent } from 'react';
import { Badge } from '@ax-harness/reference/components/ui/badge';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { Select } from '@/components/fields';
import type { TemplateSummary } from '@/lib/client/types';
import { filterTemplates, NO_FILTER, templatePhases, versionLabel, type TemplateFilter, type TemplateSource } from '@/lib/template-filter';

/*
 * Browsing the prompt templates from a composer: search, filter by phase and by whose
 * template it is, read what each one is for and which values it fills, and choose one.
 * It sits beside the composer's Template dropdown and sets the same value, so the
 * dropdown stays the quick way to switch. The choices are radio buttons, so the arrow
 * keys move through them; Escape or Done closes the panel.
 */

export function TemplateBrowser({
  templates,
  value,
  suggested,
  onChange,
}: {
  templates: TemplateSummary[];
  value: string;
  /** The template the task's phase or the chosen kind of work suggests. */
  suggested: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<TemplateFilter>(NO_FILTER);
  const base = useId();
  const phases = templatePhases(templates);
  const shown = filterTemplates(templates, filter);

  function close(event?: KeyboardEvent) {
    if (event && event.key !== 'Escape') return;
    event?.preventDefault();
    setOpen(false);
    document.getElementById(`${base}-toggle`)?.focus();
  }

  return (
    <div className="grid gap-2">
      <button
        id={`${base}-toggle`}
        type="button"
        aria-expanded={open}
        aria-controls={`${base}-panel`}
        onClick={() => setOpen(value => !value)}
        className="justify-self-start rounded-sm text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        {open ? 'Close template browser' : 'Browse templates'}
      </button>
      {/* The panel's contents exist only while it is open, so a closed browser adds nothing to the page. */}
      <div id={`${base}-panel`} hidden={!open} onKeyDown={close} className="grid gap-3 rounded-lg border bg-background p-3">
        {open ? (
          <>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
              <label htmlFor={`${base}-query`} className="sr-only">Search templates</label>
              <input
                id={`${base}-query`}
                type="search"
                value={filter.query}
                onChange={event => setFilter(current => ({ ...current, query: event.target.value }))}
                onKeyDown={event => { if (event.key === 'Escape' && filter.query) { event.stopPropagation(); setFilter(current => ({ ...current, query: '' })); } }}
                placeholder="Search by name, purpose, skill or #tag"
                autoComplete="off"
                className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
              <label htmlFor={`${base}-phase`} className="sr-only">Filter templates by phase</label>
              <Select id={`${base}-phase`} value={filter.phase} onChange={event => setFilter(current => ({ ...current, phase: event.target.value }))} className="sm:w-40">
                <option value="all">All phases</option>
                {phases.map(phase => <option key={phase.id} value={phase.id}>{phase.title}</option>)}
              </Select>
              <label htmlFor={`${base}-source`} className="sr-only">Filter templates by source</label>
              <Select id={`${base}-source`} value={filter.source} onChange={event => setFilter(current => ({ ...current, source: event.target.value as TemplateSource }))} className="sm:w-36">
                <option value="all">All templates</option>
                <option value="built-in">Built-in</option>
                <option value="yours">Yours</option>
              </Select>
            </div>

            {shown.length === 0 ? (
              <p role="status" className="text-sm text-muted-foreground">No template matches. Clear the search or the filters.</p>
            ) : (
              <fieldset className="grid max-h-80 gap-1 overflow-y-auto">
                <legend className="sr-only">Templates</legend>
                {shown.map(template => {
                  const selected = template.id === value;
                  const radio = `${base}-${template.id}`;
                  // The radio's name is the template's title; what it is for, the values it
                  // fills and its version are its description, read after the name.
                  return (
                    <div
                      key={template.id}
                      onClick={() => onChange(template.id)}
                      className={cn(
                        'grid cursor-pointer gap-1 rounded-md border px-3 py-2 text-sm transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring',
                        selected ? 'border-primary bg-primary/5' : 'border-transparent hover:bg-muted/60',
                      )}
                    >
                      <span className="flex flex-wrap items-center gap-2">
                        <input
                          id={radio}
                          type="radio"
                          name={`${base}-template`}
                          value={template.id}
                          checked={selected}
                          onChange={() => onChange(template.id)}
                          aria-describedby={`${radio}-about`}
                          className="accent-primary"
                        />
                        <label htmlFor={radio} className="cursor-pointer font-medium">{template.title}</label>
                        <Badge variant={template.builtIn ? 'secondary' : 'outline'}>{template.builtIn ? 'Built-in' : 'Yours'}</Badge>
                        <span className="text-xs text-muted-foreground">{template.phaseTitle}</span>
                        {template.id === suggested ? <span className="text-xs font-medium text-primary">Suggested</span> : null}
                      </span>
                      <span id={`${radio}-about`} className="grid gap-1 pl-6">
                        {template.description ? <span className="text-xs text-muted-foreground">{template.description}</span> : null}
                        <span className="font-mono text-[11px] break-words text-muted-foreground">
                          {template.id === suggested ? 'Suggested. ' : ''}{template.variables.length ? `Fills ${template.variables.join(', ')}` : 'Fills no values'}
                          {template.inputs.length ? ` · you fill in ${template.inputs.join(', ')}` : ''}
                          {template.tags.length ? ` · ${template.tags.map(tag => `#${tag}`).join(' ')}` : ''} · version {versionLabel(template.hash)}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </fieldset>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground" aria-live="polite">{shown.length} of {templates.length} templates</span>
              <Button type="button" size="sm" variant="outline" onClick={() => close()}>Done</Button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
