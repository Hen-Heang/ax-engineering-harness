import { NextResponse } from 'next/server';
import { refused, sessions, storeError } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const manager = sessions();
  const result = await manager.load((await params).id);
  if (!result.ok) return storeError(result.error);
  return NextResponse.json({ session: result.value, history: await manager.history(result.value), live: manager.isLive(result.value.id) });
}
