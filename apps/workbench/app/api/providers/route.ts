import { NextResponse } from 'next/server';
import { refused, sessions, store } from '@/lib/server/context';
import { detectClaude } from '@/lib/server/providers/claude-code';

export const dynamic = 'force-dynamic';

/** What is actually installed, whether it is switched on, and what is running. */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const fresh = new URL(request.url).searchParams.get('fresh') === '1';
  const [claude, settings] = await Promise.all([detectClaude(process.env, fresh), store().getSettings()]);
  return NextResponse.json({
    claudeCode: { ...claude, enabled: settings.claudeCode.enabled },
    manual: { available: true },
    running: sessions().running(),
  });
}
