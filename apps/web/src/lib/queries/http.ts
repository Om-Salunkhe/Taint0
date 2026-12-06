// The hooks' one way to call this app's /api routes (conventions: apps/web/AGENTS.md). Routes answer errors as RFC
// 9457 Problem Details; this turns every failure (no network, a crash page, a bad body) into an HttpError with a
// message a person can act on, plus the machine-readable code and the request ID to quote in a report.

/** A failed call to this app's API. `status` is 0 when the server couldn't be reached. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly requestId?: string,
    readonly fieldErrors: { pointer?: string; parameter?: string; detail: string }[] = [],
  ) {
    super(message);
  }
}

/** True for answers that won't change by asking again: bad input, not found, not allowed, conflicts. */
export function isFinalError(err: unknown): boolean {
  return err instanceof HttpError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429;
}

/**
 * A `refetchInterval` that polls every `ms`, slows to every 30 s while the service is failing, and stops on an answer
 * that won't change (e.g. a trade that doesn't exist). Polling also pauses while the tab is hidden (TanStack default).
 */
export function poll<Q extends { state: { status: string; error: unknown } }>(ms: number | ((q: Q) => number)) {
  return (q: Q): number | false => {
    if (q.state.status === "error" || q.state.error) {
      if (isFinalError(q.state.error)) return false;
      return Math.max(typeof ms === "number" ? ms : ms(q), 30_000);
    }
    return typeof ms === "number" ? ms : ms(q);
  };
}

interface ProblemBody {
  title?: string;
  detail?: string;
  code?: string;
  requestId?: string;
  errors?: { pointer?: string; parameter?: string; detail: string }[];
}

async function toHttpError(res: Response, fallback: string): Promise<HttpError> {
  const body = (await res.json().catch(() => undefined)) as ProblemBody | undefined;
  const requestId = body?.requestId ?? res.headers.get("X-Request-Id") ?? undefined;
  let message = body?.detail ?? body?.title;
  if (!message) {
    // No Problem Details: a host or proxy answered (a cold start, a deploy). Say what that means, not the status code.
    message =
      res.status >= 502 && res.status <= 504
        ? `${fallback}. The server is starting up or briefly down. Try again in a minute.`
        : res.status >= 500
          ? `${fallback}. The server ran into a problem. Try again in a moment.`
          : res.status === 404
            ? `${fallback}. It doesn't exist or was removed.`
            : `${fallback}.`;
  }
  // An unexpected server error: give a short reference to quote, so it can be found in the logs.
  if (body?.code === "INTERNAL" && requestId) message += ` Reference: ${requestId.slice(0, 8)}.`;
  return new HttpError(res.status, message, body?.code, requestId, body?.errors);
}

const SERVICE_DOWN = new Set(["AGENTS_UNAVAILABLE", "AGENTS_TIMEOUT", "UPSTREAM_ERROR", "UPSTREAM_MISCONFIGURED"]);

/** True when the failure is a service being down or unreachable, not something about this request. */
export function isServiceDown(err: unknown): boolean {
  if (!(err instanceof HttpError)) return false;
  return err.status === 0 || (err.code !== undefined && SERVICE_DOWN.has(err.code)) || (err.status >= 502 && err.status <= 504);
}

// The last ETag each URL answered with: the version of what's on screen, for If-Match on writes.
const etags = new Map<string, string>();

/** The ETag `url` last answered with, if any. */
export const lastEtag = (url: string) => etags.get(url);

async function send(url: string, init: RequestInit | undefined, fallback: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new HttpError(0, `${fallback}. You may be offline: check your connection and try again.`);
  }
  if (!res.ok) throw await toHttpError(res, fallback);
  const etag = res.headers.get("ETag");
  if (etag && (!init?.method || init.method === "GET")) etags.set(url, etag);
  return res;
}

async function readJson<T>(res: Response, fallback: string): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    throw new HttpError(res.status, `${fallback}. The server sent an unexpected reply. Try again in a moment.`);
  }
}

/**
 * GET as JSON. The browser revalidates with the route's ETag on its own, so an unchanged poll costs a 304, not a
 * full body.
 */
export async function getJson<T>(url: string, fallback: string): Promise<T> {
  return readJson<T>(await send(url, undefined, fallback), fallback);
}

/** A page of a list, with the total count from X-Total-Count. */
export async function getPage<T>(url: string, fallback: string): Promise<{ items: T[]; total: number; headers: Headers }> {
  const res = await send(url, undefined, fallback);
  const items = await readJson<T[]>(res, fallback);
  return { items, total: Number(res.headers.get("X-Total-Count") ?? items.length), headers: res.headers };
}

export interface WriteOptions {
  /** Makes the write safe to retry: the server answers a repeat with the first result. One key per user intent. */
  idempotencyKey?: string;
  /** Only act on this version (an ETag); the server answers 412 if it changed. */
  ifMatch?: string;
}

/** A new idempotency key for one user action (a click, a submit). */
export const newIdempotencyKey = () => crypto.randomUUID();

async function write<T>(method: "POST" | "PUT", url: string, body: unknown, fallback: string, opts: WriteOptions = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  if (opts.ifMatch) headers["If-Match"] = opts.ifMatch;
  const init = { method, headers, body: JSON.stringify(body) };
  try {
    return await readJson<T>(await send(url, init, fallback), fallback);
  } catch (err) {
    // A lost connection may have lost only the answer. With a key, asking once more is safe: the server replays it.
    if (err instanceof HttpError && err.status === 0 && (opts.idempotencyKey || method === "PUT")) {
      return readJson<T>(await send(url, init, fallback), fallback);
    }
    throw err;
  }
}

export const postJson = <T>(url: string, body: unknown, fallback: string, opts?: WriteOptions) =>
  write<T>("POST", url, body, fallback, opts);

export const putJson = <T>(url: string, body: unknown, fallback: string, opts?: WriteOptions) =>
  write<T>("PUT", url, body, fallback, opts);
