import { NextResponse } from 'next/server';
import { jsonBody, refused, store, storeError } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const projectId = new URL(request.url).searchParams.get('project') ?? undefined;
  return NextResponse.json(await store().listTasks(projectId));
}

export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const result = await store().createTask({
    projectId: body.value['projectId'],
    title: body.value['title'],
    description: body.value['description'],
    acceptanceChecks: body.value['acceptanceChecks'],
  });
  return result.ok ? NextResponse.json({ task: result.value }, { status: 201 }) : storeError(result.error);
}
