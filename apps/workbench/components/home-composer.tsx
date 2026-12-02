'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { SessionRecord, TaskRecord } from '@ax-harness/core';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { Field, FormError, Select, TextArea } from '@/components/fields';
import { TemplateBrowser } from '@/components/template-browser';
import { TemplateInputs, type InputValues } from '@/components/template-inputs';
import { suggestedTemplate } from '@/components/session-start';
import { preview, send } from '@/lib/client/api';
import { useDraft } from '@/lib/client/drafts';
import type { ProviderStatus, RenderedTemplate, TemplateSummary } from '@/lib/client/types';
import { splitCapture } from '@/lib/capture';

/*
 * Home's composer: describe the work, choose the project and what kind of work it is,
 * see the exact prompt, and start. Nothing is created until Start: an abandoned draft
 * leaves no task behind (its text stays in this browser tab only). Starting creates
 * the task and its first session through the same routes the task page uses, so the
 * same validation, permissions and records apply. Choosing an intent only chooses a
 * template; it never changes what the assistant may do.
 */

type Intent = 'investigate' | 'plan' | 'implement' | 'review' | 'verify' | 'handoff';

const INTENTS: { id: Intent; label: string }[] = [
  { id: 'investigate', label: 'Investigate' },
  { id: 'plan', label: 'Plan' },
  { id: 'implement', label: 'Implement' },
  { id: 'review', label: 'Review' },
  { id: 'verify', label: 'Verify' },
  { id: 'handoff', label: 'Handoff' },
];

const DRAFT_KEY = 'home:composer';
const PREVIEW_DELAY_MS = 300;

export function HomeComposer({
  projects,
  defaultProjectId,
  initialTemplateId = null,
  templates,
  providers,
}: {
  projects: { id: string; name: string }[];
  defaultProjectId: string | null;
  /** A template chosen in the Prompt Library before arriving here. */
  initialTemplateId?: string | null;
  templates: TemplateSummary[];
  providers: ProviderStatus;
}) {
  const router = useRouter();
  const claudeUsable = providers.claudeCode.available && providers.claudeCode.enabled;
  const [text, setText] = useDraft(DRAFT_KEY);
  const [projectId, setProjectId] = useState(defaultProjectId ?? projects[0]?.id ?? '');
  const initialTemplate = templates.find(template => template.id === initialTemplateId);
  const [intent, setIntent] = useState<Intent>(() => INTENTS.find(option => option.id === initialTemplate?.phase && option.id !== 'implement')?.id ?? 'investigate');
  const [templateId, setTemplateId] = useState(() => initialTemplate?.id ?? suggestedTemplate(templates, 'investigate'));
  const [provider, setProvider] = useState<'claude-code' | 'manual'>(claudeUsable ? 'claude-code' : 'manual');
  const [rendered, setRendered] = useState<RenderedTemplate | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [edited, setEdited] = useState<string | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdTask, setCreatedTask] = useState<string | null>(null);
  const [inputs, setInputs] = useState<InputValues>({});
  const sequence = useRef(0);

  const { title, description } = splitCapture(text);
  const chosen = templates.find(template => template.id === templateId);
  // Only the chosen template's blanks are sent; values typed for others stay in the form.
  const chosenInputs = Object.fromEntries((chosen?.inputs ?? []).map(name => [name, inputs[name] ?? '']));
  const inputsKey = JSON.stringify(chosenInputs);

  // The preview follows the draft, a moment after typing stops. It creates nothing.
  useEffect(() => {
    if (!title || !projectId || !templateId) return;
    const request = ++sequence.current;
    const timer = window.setTimeout(() => {
      void preview<RenderedTemplate>('/api/prompts/render', { templateId, projectId, title, description, inputs: JSON.parse(inputsKey) }).then(reply => {
        if (request !== sequence.current) return;
        if (reply.ok) {
          setRendered(reply.data);
          setPreviewError(null);
        } else {
          setPreviewError(reply.error);
        }
      });
    }, PREVIEW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [title, description, projectId, templateId, inputsKey]);

  const current = title && rendered?.template.id === templateId ? rendered : null;
  const prompt = edited ?? current?.text ?? '';
  const missing = current?.missing ?? [];
  const canStart = Boolean(title && projectId && templateId && current && missing.length === 0 && prompt.trim()) && !busy
    && (provider === 'manual' || claudeUsable);

  function chooseIntent(next: Intent) {
    setIntent(next);
    setTemplateId(suggestedTemplate(templates, next));
    setEdited(null);
  }

  async function createTask(): Promise<TaskRecord | null> {
    const created = await send<{ task: TaskRecord }>('POST', '/api/tasks', { projectId, title, description });
    if (!created.ok) {
      setError(created.error);
      return null;
    }
    return created.data.task;
  }

  async function start() {
    if (!canStart) return;
    setBusy(true);
    setError(null);
    setCreatedTask(null);
    const task = await createTask();
    if (!task) {
      setBusy(false);
      return;
    }
    const started = await send<{ session: SessionRecord }>('POST', '/api/sessions', { taskId: task.id, provider, templateId, prompt, inputs: chosenInputs });
    setBusy(false);
    if (!started.ok) {
      // The task exists now; say so rather than leaving it unmentioned.
      setError(`The task was created, but the session did not start: ${started.error}`);
      setCreatedTask(task.id);
      setText('');
      return;
    }
    setText('');
    router.push(`/tasks/${task.id}?session=${started.data.session.id}`);
  }

  async function taskOnly() {
    if (!title || !projectId || busy) return;
    setBusy(true);
    setError(null);
    const task = await createTask();
    setBusy(false);
    if (!task) return;
    setText('');
    router.push(`/tasks/${task.id}`);
  }

  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void start();
    }
  }

  const claudeNote = !providers.claudeCode.available
    ? providers.claudeCode.reason ?? 'Claude Code was not found.'
    : !providers.claudeCode.enabled ? 'Turned off. Turn it on in Settings.' : null;

  return (
    <form
      aria-label="Start a session"
      onSubmit={event => { event.preventDefault(); void start(); }}
      className="grid gap-4 rounded-xl border bg-card p-4 shadow-xs"
    >
      <Field label="Describe the task" htmlFor="home-text" hint="The first line becomes the task’s name; the rest is kept as its details. Nothing is saved until you start.">
        <TextArea
          id="home-text"
          value={text}
          onChange={event => { setText(event.target.value); }}
          onKeyDown={onKey}
          className="max-h-80 min-h-28 text-base sm:text-sm"
          placeholder={'Add order cancellation\nPENDING and PAID orders can be cancelled; refunds are out of scope.'}
        />
      </Field>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">What kind of work</legend>
        <div className="flex flex-wrap gap-1.5">
          {INTENTS.map(option => {
            const unavailable = option.id === 'implement';
            const selected = intent === option.id;
            return (
              <label
                key={option.id}
                title={unavailable ? 'Implementation starts on the task page once its plan is approved.' : undefined}
                className={cn(
                  'relative inline-flex h-8 items-center rounded-full border px-3 text-sm transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring',
                  selected ? 'border-primary bg-primary/10 font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
                  unavailable && 'cursor-not-allowed opacity-60 hover:text-muted-foreground',
                )}
              >
                <input
                  type="radio"
                  name="home-intent"
                  value={option.id}
                  checked={selected}
                  disabled={unavailable}
                  onChange={() => chooseIntent(option.id)}
                  className="sr-only"
                />
                {option.label}
              </label>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">
          Picks a template only; the assistant’s permissions do not change. Implementation starts on the task page once its plan is approved.
        </p>
      </fieldset>

      <div className="grid items-start gap-3 sm:grid-cols-3">
        <Field label="Project" htmlFor="home-project">
          <Select id="home-project" value={projectId} onChange={event => { setProjectId(event.target.value); setEdited(null); }}>
            {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          </Select>
        </Field>
        <Field label="Template" htmlFor="home-template">
          <Select id="home-template" value={templateId} onChange={event => { setTemplateId(event.target.value); setEdited(null); }}>
            {templates.map(template => (
              <option key={template.id} value={template.id}>{template.title}{template.builtIn ? '' : ' (yours)'}</option>
            ))}
          </Select>
        </Field>
        <Field label="Assistant" htmlFor="home-provider" {...(provider === 'claude-code' || claudeNote === null ? {} : { hint: `Claude Code: ${claudeNote}` })}>
          <Select id="home-provider" value={provider} onChange={event => setProvider(event.target.value as 'claude-code' | 'manual')}>
            <option value="claude-code" disabled={!claudeUsable}>Claude Code · read-only{claudeUsable ? '' : ' (unavailable)'}</option>
            <option value="manual">Manual · copy and paste</option>
          </Select>
        </Field>
      </div>

      <TemplateBrowser
        templates={templates}
        value={templateId}
        suggested={suggestedTemplate(templates, intent)}
        onChange={id => { setTemplateId(id); setEdited(null); }}
      />

      <TemplateInputs
        names={chosen?.inputs ?? []}
        values={inputs}
        onChange={next => { setInputs(next); setEdited(null); }}
        missing={current?.missing ?? []}
      />

      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            aria-expanded={showPrompt}
            aria-controls="home-prompt-panel"
            onClick={() => setShowPrompt(value => !value)}
            className="rounded-sm text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {showPrompt ? 'Hide prompt' : 'Preview prompt'}
          </button>
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {!title ? 'Describe the task to see the prompt.'
              : previewError ? previewError
                : !current ? 'Preparing the prompt…'
                  : missing.length ? `Cannot be sent: the template needs ${missing.join(', ')}.`
                    : edited !== null ? 'Edited by you; the session records that.'
                      : `${prompt.split('\n').length} lines, filled from the task and project.`}
          </span>
        </div>
        <div id="home-prompt-panel" hidden={!showPrompt} className="grid gap-2">
          <Field label="Prompt to send" htmlFor="home-prompt">
            <TextArea
              id="home-prompt"
              value={prompt}
              onChange={event => setEdited(event.target.value)}
              className="min-h-56 font-mono text-xs"
              disabled={!current}
            />
          </Field>
          {edited !== null ? (
            <div><Button type="button" variant="ghost" size="sm" onClick={() => setEdited(null)}>Reset to the template</Button></div>
          ) : null}
          {current?.empty.length ? <p className="text-xs text-muted-foreground">Empty, sent as “(none recorded)”: {current.empty.join(', ')}.</p> : null}
        </div>
      </div>

      <FormError message={error} />
      {createdTask ? <p className="text-sm"><Link href={`/tasks/${createdTask}`} className="font-medium underline">Open the task</Link> to start its session there.</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={!canStart}>{busy ? 'Starting…' : provider === 'manual' ? 'Start manual session' : 'Start with Claude Code'}</Button>
        <Button type="button" variant="ghost" onClick={() => void taskOnly()} disabled={busy || !title || !projectId}>Create task only</Button>
        <span className="text-xs text-muted-foreground">⌘/Ctrl + Enter starts</span>
      </div>
      {provider === 'claude-code' ? (
        <p className="text-xs text-muted-foreground">Claude Code runs in the project folder with only Read, Grep and Glob: it can read and search, never change anything. Each turn uses your own plan.</p>
      ) : (
        <p className="text-xs text-muted-foreground">Manual runs nothing: copy the prompt to any assistant and paste its reply back on the task page.</p>
      )}
    </form>
  );
}
