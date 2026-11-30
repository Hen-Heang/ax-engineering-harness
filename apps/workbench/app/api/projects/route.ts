import { NextResponse } from 'next/server';
import { jsonBody, refused, store, storeError } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  return NextResponse.json(await store().listProjects());
}

/** Registers a local directory. Reads nothing inside it. */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const result = await store().addProject({ name: body.value['name'], root: body.value['root'] });
  return result.ok ? NextResponse.json({ project: result.value }, { status: 201 }) : storeError(result.error);
}
