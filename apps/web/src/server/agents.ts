// The one place the web app talks to the agents HTTP API (apps/agents). Route handlers only: it reads the server-only
// AGENTS_API_TOKEN (t3-env throws if this module is ever evaluated in the browser).

import { NextResponse } from "next/server";
import { env } from "@/env";

/** An agents API call that failed, with an HTTP status the route can pass on and a message the UI can show. */
export class AgentsApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 10_000;

/** What the user should read for each agents error code. 409 means the step isn't possible in the trade's state. */
function messageFor(status: number, code: string, detail?: string): string {
  if (code === "UNAUTHORIZED") return "The web server's AGENTS_API_TOKEN was refused by the agents API.";
  if (code === "NOT_FOUND") return "Not found.";
  if (code === "ALREADY_DECIDED") return "This was already decided.";
  if (status === 409) return detail ? `Not possible right now: ${detail}` : "Not possible in this state.";
  if (code.startsWith("EVIDENCE_")) return detail ? `Evidence service: ${detail}` : "The evidence service failed.";
  return detail ?? code;
}

/**
 * Calls the agents API and returns its JSON. Throws `AgentsApiError` for an error response, and a 503 one when the
 * agents can't be reached, so routes show "not available" rather than stale or invented data.
 */
export async function agentsFetch<T>(path: string, init?: { method?: "GET" | "POST"; body?: unknown }): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (env.AGENTS_API_TOKEN) headers.Authorization = `Bearer ${env.AGENTS_API_TOKEN}`;
  if (init?.body !== undefined) headers["Content-Type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(new URL(path, env.AGENTS_API_URL), {
      method: init?.method ?? "GET",
      headers,
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new AgentsApiError(503, "AGENTS_UNAVAILABLE", "The agents service is not available right now.");
  }

  const body = (await res.json().catch(() => undefined)) as unknown;
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string } } | undefined)?.error;
    const code = err?.code ?? `HTTP_${res.status}`;
    throw new AgentsApiError(res.status, code, messageFor(res.status, code, err?.message));
  }
  return body as T;
}

/** Turns any error into the `{ error: string }` response the web app's hooks read (`readApiError`). */
export function agentsErrorResponse(err: unknown): NextResponse {
  if (err instanceof AgentsApiError) {
    // The agents' 401 is the web server's misconfiguration, not the user's: don't pass it on as a login prompt.
    const status = err.status === 401 ? 502 : err.status;
    return NextResponse.json({ error: err.message, code: err.code }, { status });
  }
  console.error("[agents]", err);
  return NextResponse.json({ error: "Unexpected error talking to the agents." }, { status: 500 });
}
