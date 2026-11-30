import { NextResponse } from 'next/server';
import { jsonBody, refused, store, storeError } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  return NextResponse.json(await store().listTemplates());
}

/** Saves a personal template from its full source text. */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const result = await store().saveTemplate(body.value['source']);
  return result.ok ? NextResponse.json({ template: result.value }, { status: 201 }) : storeError(result.error);
}
