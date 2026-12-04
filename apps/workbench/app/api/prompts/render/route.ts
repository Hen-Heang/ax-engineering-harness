import { NextResponse } from 'next/server';
import { checkInputValues, renderTemplate, type TaskRecord } from '@ax-harness/core';
import { jsonBody, refused, store, storeError } from '@/lib/server/context';
import { templateValues } from '@/lib/server/prompt-values';

export const dynamic = 'force-dynamic';

/** Renders a template for a task, reporting missing and empty values. Sends nothing anywhere. */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const url = new URL(request.url);
  const template = await store().getTemplate(url.searchParams.get('template') ?? '');
  if (!template) return NextResponse.json({ error: 'No such template.' }, { status: 404 });
  const task = await store().getTask(url.searchParams.get('task') ?? '');
  if (!task.ok) return storeError(task.error);
  const project = await store().getProject(task.value.projectId);
  const { sessions } = await store().listSessions({ taskId: task.value.id });
  const rendered = renderTemplate(template, await templateValues(task.value, project, sessions));
  return NextResponse.json({ template: { id: template.id, hash: template.hash }, ...rendered });
}

const MAX_DRAFT_TITLE = 200;
const MAX_DRAFT_DESCRIPTION = 16 * 1024;

/**
 * Renders a template with the blanks the person has filled in, for one of two subjects:
 *
 * - `taskId`: an existing task, as a session on its page would be started.
 * - `projectId`, `title`, `description`: a task that does not exist yet. Home's
 *   composer previews the prompt from the text being typed, before anything is
 *   created. The draft is built in memory for this response and never saved.
 *
 * Either way nothing is stored and nothing is sent to an assistant.
 */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const { templateId, taskId, projectId, title, description } = body.value;
  const inputs = checkInputValues(body.value['inputs']);
  if (!inputs.ok) return NextResponse.json({ error: inputs.message }, { status: 400 });
  if (typeof templateId !== 'string') return NextResponse.json({ error: 'Choose a template.' }, { status: 400 });
  const template = await store().getTemplate(templateId);
  if (!template) return NextResponse.json({ error: 'No such template.' }, { status: 404 });

  if (taskId !== undefined) {
    if (typeof taskId !== 'string') return NextResponse.json({ error: 'Choose a task.' }, { status: 400 });
    const task = await store().getTask(taskId);
    if (!task.ok) return storeError(task.error);
    const project = await store().getProject(task.value.projectId);
    const { sessions } = await store().listSessions({ taskId: task.value.id });
    const rendered = renderTemplate(template, await templateValues(task.value, project, sessions), inputs.values);
    return NextResponse.json({ template: { id: template.id, hash: template.hash }, ...rendered });
  }

  if (typeof projectId !== 'string') return NextResponse.json({ error: 'Choose a project and a template.' }, { status: 400 });
  if (typeof title !== 'string' || title.trim() === '' || title.length > MAX_DRAFT_TITLE) return NextResponse.json({ error: 'Describe the task first.' }, { status: 400 });
  if (description !== undefined && (typeof description !== 'string' || description.length > MAX_DRAFT_DESCRIPTION)) {
    return NextResponse.json({ error: 'The details are too long to preview.' }, { status: 400 });
  }
  const project = await store().getProject(projectId);
  if (!project) return NextResponse.json({ error: 'No such project.' }, { status: 404 });
  const now = new Date().toISOString();
  const draft: TaskRecord = {
    schemaVersion: 1, id: 'draft', projectId, title: title.trim(), description: description ?? '', phase: 'requirement',
    status: 'open', acceptanceChecks: [], createdAt: now, updatedAt: now,
  };
  const rendered = renderTemplate(template, await templateValues(draft, project, []), inputs.values);
  return NextResponse.json({ template: { id: template.id, hash: template.hash }, ...rendered });
}
