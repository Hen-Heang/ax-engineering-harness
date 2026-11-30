import { NextResponse } from 'next/server';
import { renderTemplate } from '@ax-harness/core';
import { refused, store, storeError } from '@/lib/server/context';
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
