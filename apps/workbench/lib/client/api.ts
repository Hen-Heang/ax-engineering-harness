type Reply<T> = { ok: true; data: T } | { ok: false; error: string };

async function request<T>(method: string, url: string, body?: unknown): Promise<Reply<T>> {
  try {
    const response = await fetch(url, {
      method,
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      credentials: 'same-origin',
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) return { ok: false, error: data.error ?? `The request failed (${response.status}).` };
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, error: 'The workbench did not respond. Is it still running?' };
  }
}

/** Sends a JSON request to the workbench's own API and returns its message on failure. */
export function send<T>(method: 'POST' | 'PATCH' | 'PUT', url: string, body: unknown): Promise<Reply<T>> {
  return request<T>(method, url, body);
}

/** Reads JSON from the workbench's own API. */
export function get<T>(url: string): Promise<Reply<T>> {
  return request<T>('GET', url);
}
