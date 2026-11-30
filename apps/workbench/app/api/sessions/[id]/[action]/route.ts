import { NextResponse } from 'next/server';
import { jsonBody, refused, sessions, storeError } from '@/lib/server/context';
import type { StreamMessage } from '@/lib/server/sessions';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string; action: string }> };

const ACTIONS = ['messages', 'result', 'reply', 'manual-result', 'stop'] as const;

export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const { id, action } = await params;
  if (!(ACTIONS as readonly string[]).includes(action)) return NextResponse.json({ error: 'Unknown action.' }, { status: 404 });
  const body = await jsonBody(request);
  if (!body.ok) return body.response;

  const manager = sessions();
  const result =
    action === 'messages' ? await manager.send(id, body.value['text'])
    : action === 'result' ? await manager.requestResult(id)
    : action === 'reply' ? await manager.manualReply(id, body.value['reply'])
    : action === 'manual-result' ? await manager.manualResult(id, body.value['result'])
    : await manager.stop(id);
  return result.ok ? NextResponse.json({ session: result.value }, { status: action === 'stop' ? 200 : 202 }) : storeError(result.error);
}

/**
 * Server-sent events for the running turn: first the events received so far, then
 * each new one, then `turn-ended` with the saved session. When nothing is running
 * the stream says `idle` and closes.
 */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const { id, action } = await params;
  if (action !== 'events') return NextResponse.json({ error: 'Unknown action.' }, { status: 404 });

  const encoder = new TextEncoder();
  let cleanup: () => void = () => undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const write = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };
      const close = () => {
        if (closed) return;
        closed = true;
        cleanup();
        try { controller.close(); } catch { /* already closed */ }
      };
      const subscription = sessions().subscribe(id, (message: StreamMessage) => {
        if (message.type === 'event') {
          write('session-event', message.event);
        } else {
          write('turn-ended', message.session);
          close();
        }
      });
      if (!subscription) {
        write('idle', {});
        close();
        return;
      }
      for (const event of subscription.replay) write('session-event', event);
      const heartbeat = setInterval(() => {
        if (closed) return;
        try { controller.enqueue(encoder.encode(': keep-alive\n\n')); } catch { close(); }
      }, 15_000);
      cleanup = () => {
        clearInterval(heartbeat);
        subscription.unsubscribe();
      };
      request.signal.addEventListener('abort', close);
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' },
  });
}
