/** Sends a JSON request to the workbench's own API and returns its message on failure. */
export async function send<T>(method: 'POST' | 'PATCH', url: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) return { ok: false, error: data.error ?? `The request failed (${response.status}).` };
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, error: 'The workbench did not respond. Is it still running?' };
  }
}
