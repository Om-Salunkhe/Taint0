// The one toolkit every /api route uses, so all of them behave the same way:
//   - errors are RFC 9457 Problem Details (application/problem+json) with a machine-readable `code`;
//   - every response carries X-Request-Id, and every request logs one structured JSON line;
//   - writes are same-origin only, rate limited, and replayable with an Idempotency-Key;
//   - reads carry Cache-Control and an ETag, and answer 304 when nothing changed.

import { createHash, randomUUID } from "node:crypto";
import { z, type ZodTypeAny } from "zod";
import { AgentsApiError } from "./agents";

// ---------------------------------------------------------------- problems

export interface FieldError {
  /** JSON Pointer into the request body (`/amountUsdc`), or the query parameter's name. */
  pointer?: string;
  parameter?: string;
  detail: string;
}

/** An error a route throws on purpose. `route()` turns it into a Problem Details response. */
export class Problem extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly title: string,
    detail?: string,
    readonly extra: { errors?: FieldError[]; headers?: Record<string, string> } = {},
  ) {
    super(detail ?? title);
  }
}

const problemType = (code: string) => `urn:taintzero:problem:${code.toLowerCase().replaceAll("_", "-")}`;

function problemResponse(p: Problem, requestId: string, instance: string): Response {
  const body = {
    type: problemType(p.code),
    title: p.title,
    status: p.status,
    detail: p.message,
    instance,
    code: p.code,
    requestId,
    ...(p.extra.errors?.length ? { errors: p.extra.errors } : {}),
  };
  return new Response(JSON.stringify(body), {
    status: p.status,
    headers: { "Content-Type": "application/problem+json", "Cache-Control": "no-store", ...p.extra.headers },
  });
}

/** Maps anything thrown inside a route to a Problem, without leaking internals for unexpected errors. */
function toProblem(err: unknown): Problem {
  if (err instanceof Problem) return err;
  if (err instanceof AgentsApiError) {
    switch (true) {
      case err.code === "AGENTS_UNAVAILABLE":
        return new Problem(503, err.code, "Agents offline", err.message, { headers: { "Retry-After": "5" } });
      case err.code === "AGENTS_TIMEOUT":
        return new Problem(504, err.code, "Agents too slow", err.message);
      // The agents' 401/403 is this server's misconfiguration, not the caller's: never pass it on as a login prompt.
      case err.status === 401 || err.status === 403:
        return new Problem(502, "UPSTREAM_MISCONFIGURED", "Agents service misconfigured", err.message);
      case err.status === 404:
        return new Problem(404, "NOT_FOUND", "Not found", err.message);
      case err.status === 409:
        return new Problem(409, err.code === `HTTP_409` ? "CONFLICT" : err.code, "Not possible right now", err.message);
      case err.status === 400 || err.status === 422:
        return new Problem(422, "VALIDATION_FAILED", "Not accepted", err.message);
      case err.status === 429:
        return new Problem(429, "RATE_LIMITED", "Too many requests", err.message, { headers: { "Retry-After": "5" } });
      default:
        return new Problem(502, "UPSTREAM_ERROR", "Agents error", err.message);
    }
  }
  return new Problem(500, "INTERNAL", "Server error", "The app server hit an unexpected problem. Try again in a moment.");
}

// ---------------------------------------------------------------- request checks

/** Parses a JSON body against a schema: 400 when it isn't JSON, 422 with field errors when it doesn't fit. */
export function parseBody<S extends ZodTypeAny>(text: string, schema: S): z.infer<S> {
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    throw new Problem(400, "MALFORMED_JSON", "Malformed JSON", "The app sent a request the server couldn't read. Reload the page and try again.");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((i) => ({ pointer: `/${i.path.join("/")}`, detail: i.message }));
    throw new Problem(422, "VALIDATION_FAILED", "Invalid request", errors[0]?.detail ?? "The request body is invalid.", {
      errors,
    });
  }
  return parsed.data;
}

/** Parses query parameters against a schema: 400 with the offending parameters. */
export function parseQuery<S extends ZodTypeAny>(request: Request, schema: S): z.infer<S> {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = schema.safeParse(params);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((i) => ({ parameter: String(i.path[0] ?? ""), detail: i.message }));
    throw new Problem(400, "INVALID_QUERY", "Invalid query", errors[0]?.detail ?? "A query parameter is invalid.", {
      errors,
    });
  }
  return parsed.data;
}

/** Parses a path parameter: a malformed ID can't name anything, so it's a 404. */
export function parseId(value: string, pattern: RegExp, what: string): string {
  if (!pattern.test(value)) throw new Problem(404, "NOT_FOUND", "Not found", `No ${what} has this ID.`);
  return value;
}

// ---------------------------------------------------------------- responses

const etagOf = (text: string) => `W/"${createHash("sha1").update(text).digest("base64url")}"`;

export type CachePolicy =
  /** Changes often: always revalidate, answered 304 when unchanged. */
  | "revalidate"
  /** Private values (balances): never stored. */
  | "no-store"
  /** Settings: reuse for `maxAge` seconds. */
  | { maxAge: number };

function cacheControl(policy: CachePolicy): string {
  if (policy === "no-store") return "no-store";
  if (policy === "revalidate") return "private, no-cache";
  return `private, max-age=${policy.maxAge}`;
}

/** 200 with JSON, Cache-Control and (unless no-store) an ETag; 304 when the caller's If-None-Match still matches. */
export function ok(request: Request, body: unknown, cache: CachePolicy, headers: Record<string, string> = {}): Response {
  const text = JSON.stringify(body);
  const h: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": cacheControl(cache), ...headers };
  if (cache !== "no-store") {
    const etag = etagOf(text);
    h.ETag = etag;
    const match = request.headers.get("If-None-Match");
    if (match && match.split(",").some((t) => t.trim() === etag || t.trim() === "*")) {
      return new Response(null, { status: 304, headers: h });
    }
  }
  return new Response(text, { status: 200, headers: h });
}

/** The ETag `ok()` would send for this body, for If-Match checks. */
export const etagFor = (body: unknown) => etagOf(JSON.stringify(body));

/** 201 with the new resource's URL. */
export function created(body: unknown, location: string): Response {
  return new Response(JSON.stringify(body), {
    status: 201,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", Location: location },
  });
}

/** A page of a list: the items, with X-Total-Count and RFC 8288 Link headers for next/prev. */
export function page<T>(request: Request, all: T[], limit: number, offset: number, headers: Record<string, string> = {}): Response {
  const items = all.slice(offset, offset + limit);
  const url = new URL(request.url);
  const at = (o: number) => {
    const u = new URL(url);
    u.searchParams.set("offset", String(o));
    u.searchParams.set("limit", String(limit));
    return `<${u.pathname}${u.search}>`;
  };
  const links: string[] = [];
  if (offset + limit < all.length) links.push(`${at(offset + limit)}; rel="next"`);
  if (offset > 0) links.push(`${at(Math.max(0, offset - limit))}; rel="prev"`);
  return ok(request, items, "revalidate", {
    "X-Total-Count": String(all.length),
    ...(links.length ? { Link: links.join(", ") } : {}),
    ...headers,
  });
}

/** limit/offset query parameters, shared by every list. */
export const Paging = {
  limit: z.coerce.number().int().min(1, "limit is at least 1").max(100, "limit is at most 100").default(50),
  offset: z.coerce.number().int().min(0, "offset can't be negative").default(0),
};

/** `sort=field` or `sort=-field` (descending), from a fixed set of fields. */
export function sortParam<F extends string>(
  fields: readonly [F, ...F[]],
  fallback: NoInfer<`${"" | "-"}${F}`>,
): z.ZodType<{ field: F; desc: boolean }, z.ZodTypeDef, string | undefined> {
  const allowed: string[] = fields.flatMap((f) => [f, `-${f}`]);
  return z
    .string()
    .optional()
    .transform((s) => s ?? fallback)
    .refine((s) => allowed.includes(s), `sort is one of: ${allowed.join(", ")}`)
    .transform((s) => ({ field: s.replace(/^-/, "") as F, desc: s.startsWith("-") }));
}

export function sortBy<T>(items: T[], key: (item: T) => string | number, desc: boolean): T[] {
  return [...items].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    const c = x < y ? -1 : x > y ? 1 : 0;
    return desc ? -c : c;
  });
}

// ---------------------------------------------------------------- rate limits

interface Window {
  start: number;
  count: number;
}
const g = globalThis as typeof globalThis & {
  __taintzeroRate?: Map<string, Window>;
  __taintzeroIdem?: Map<string, IdemEntry>;
};
const windows = (g.__taintzeroRate ??= new Map());
const LIMITS = { read: 600, write: 30 } as const; // per client per minute

function clientOf(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}

function rateLimit(request: Request, kind: keyof typeof LIMITS): void {
  const key = `${kind}:${clientOf(request)}`;
  const now = Date.now();
  const w = windows.get(key);
  if (!w || now - w.start >= 60_000) {
    windows.set(key, { start: now, count: 1 });
    return;
  }
  w.count += 1;
  if (w.count > LIMITS[kind]) {
    const retry = Math.ceil((w.start + 60_000 - now) / 1000);
    throw new Problem(429, "RATE_LIMITED", "Too many requests", `You're going a bit fast. Wait ${retry} seconds and try again.`, {
      headers: { "Retry-After": String(retry) },
    });
  }
}

/** Writes come only from this app's own pages: no CORS, and a cross-site request is refused. */
function sameOrigin(request: Request): void {
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const crossSite = site === "cross-site" || (origin !== null && host !== null && new URL(origin).host !== host);
  if (crossSite) throw new Problem(403, "CROSS_ORIGIN", "Forbidden", "This action only works from the app's own pages.");
}

// ---------------------------------------------------------------- idempotency

interface IdemEntry {
  fingerprint: string;
  expires: number;
  response?: { status: number; headers: [string, string][]; body: string };
}
const idem = (g.__taintzeroIdem ??= new Map());
const IDEM_TTL = 24 * 60 * 60_000;

/**
 * Runs a write once per Idempotency-Key: a retry with the same key and body gets the first answer again
 * (`Idempotent-Replayed: true`); the same key with a different body is a 422; a retry while the first is still running
 * is a 409. Without the header the write just runs. Server errors aren't stored, so they can be retried.
 */
export async function idempotent(request: Request, body: string, run: () => Promise<Response>): Promise<Response> {
  const key = request.headers.get("Idempotency-Key");
  if (key === null) return run();
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
    throw new Problem(400, "INVALID_IDEMPOTENCY_KEY", "Invalid Idempotency-Key", "Idempotency-Key is 8–128 letters, digits, - or _.");
  }
  const scoped = `${request.method} ${new URL(request.url).pathname} ${key}`;
  const fingerprint = createHash("sha256").update(body).digest("hex");
  const now = Date.now();
  for (const [k, e] of idem) if (e.expires < now) idem.delete(k);

  const seen = idem.get(scoped);
  if (seen) {
    if (seen.fingerprint !== fingerprint) {
      throw new Problem(422, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key reused", "This request was already sent with different details. Reload the page and try again.");
    }
    if (!seen.response) {
      throw new Problem(409, "REQUEST_IN_PROGRESS", "Request in progress", "Your last click is still being processed. Wait a moment.", {
        headers: { "Retry-After": "1" },
      });
    }
    const headers = new Headers(seen.response.headers);
    headers.set("Idempotent-Replayed", "true");
    return new Response(seen.response.body, { status: seen.response.status, headers });
  }

  idem.set(scoped, { fingerprint, expires: now + IDEM_TTL });
  try {
    const res = await run();
    if (res.status >= 500 || res.status === 429) idem.delete(scoped);
    else {
      const text = await res.clone().text();
      idem.set(scoped, {
        fingerprint,
        expires: now + IDEM_TTL,
        response: { status: res.status, headers: [...res.headers.entries()], body: text },
      });
    }
    return res;
  } catch (err) {
    // A Problem the route threw (validation, conflict) is final for this body; anything else may be retried.
    const p = toProblem(err);
    if (p.status >= 500 || p.status === 429) idem.delete(scoped);
    else {
      idem.set(scoped, {
        fingerprint,
        expires: now + IDEM_TTL,
        response: {
          status: p.status,
          headers: [["Content-Type", "application/problem+json"]],
          body: JSON.stringify({ type: problemType(p.code), title: p.title, status: p.status, detail: p.message, code: p.code }),
        },
      });
    }
    throw p;
  }
}

// ---------------------------------------------------------------- the wrapper

type Handler<C> = (request: Request, context: C) => Promise<Response>;

const REQUEST_ID = /^[A-Za-z0-9._-]{8,128}$/;

/**
 * Wraps a route handler: request ID, same-origin check and rate limit for writes, Problem Details for every error,
 * and one structured log line per request (no bodies, no personal data).
 */
export function route<C = unknown>(handler: Handler<C>): Handler<C> {
  return async (request, context) => {
    const started = performance.now();
    const incoming = request.headers.get("x-request-id");
    const requestId = incoming && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    const { pathname } = new URL(request.url);
    const write = !["GET", "HEAD", "OPTIONS"].includes(request.method);

    let response: Response;
    let failure: Problem | undefined;
    try {
      if (write) sameOrigin(request);
      rateLimit(request, write ? "write" : "read");
      response = await handler(request, context);
    } catch (err) {
      failure = toProblem(err);
      response = problemResponse(failure, requestId, pathname);
      if (failure.status >= 500 && !(err instanceof Problem) && !(err instanceof AgentsApiError)) {
        console.error(JSON.stringify({ level: "error", msg: "unhandled", requestId, error: String(err) }));
      }
    }

    response.headers.set("X-Request-Id", requestId);
    response.headers.set("X-Content-Type-Options", "nosniff");
    console.log(
      JSON.stringify({
        level: response.status >= 500 ? "error" : response.status >= 400 ? "warn" : "info",
        msg: "request",
        requestId,
        method: request.method,
        path: pathname,
        status: response.status,
        durationMs: Math.round(performance.now() - started),
        ...(failure ? { code: failure.code } : {}),
      }),
    );
    return response;
  };
}
