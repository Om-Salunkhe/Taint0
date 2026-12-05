// The hooks' one way to call this app's /api routes. Route handlers answer errors as `{ error: string }`.

async function readError(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => undefined)) as { error?: string } | undefined;
  return body?.error ?? fallback;
}

export async function getJson<T>(url: string, fallback: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(await readError(res, fallback));
  return (await res.json()) as T;
}

export async function postJson<T>(url: string, body: unknown, fallback: string): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res, fallback));
  return (await res.json()) as T;
}
