// The one place the web app talks to the agents HTTP API (apps/agents). Route handlers only: it reads the server-only
// AGENTS_API_TOKEN (t3-env throws if this module is ever evaluated in the browser).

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

/** "trade is requested" → "Trade is requested.": the agents' own wording, as a sentence. */
function sentence(text: string): string {
  const t = text.trim().replace(/[.:]+$/, "");
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}.`;
}

/**
 * The agents' detail when a person can read it, else undefined. Their messages are mostly short phrases ("listing is
 * proving"); a stack, a hex blob, a validation dump or a library error would only confuse, so those are dropped.
 */
function readable(detail?: string): string | undefined {
  if (!detail) return undefined;
  // Evidence errors arrive as "CODE: message"; validation errors as "✖ message → at field".
  const text = detail
    .replace(/^[A-Z][A-Z0-9_]{2,}:\s*/, "")
    .replace(/^✖\s*/, "")
    .replace(/\s*→\s*at\s+(\S+)/, " ($1)")
    .split("\n")[0]!
    .trim();
  if (!text || text.length > 180) return undefined;
  if (/0x[0-9a-f]{10,}|\bat \S+ \(|[{}[\]]|\b(ECONN|ENOTFOUND|fetch failed|undefined|null|TypeError|Error:)/i.test(text)) {
    return undefined;
  }
  // Operator-only advice ("... address is not set in .env", "Set MATCHING_FEE_ACCOUNT ...") isn't for the person using
  // the app.
  if (/\.env\b|\b[A-Z]{3,}_[A-Z_]{3,}\b/.test(text)) return undefined;
  return sentence(text);
}

/** What the person should read for each agents error: what failed and what to do, never a bare code. */
function messageFor(status: number, code: string, detail?: string): string {
  const why = readable(detail);
  switch (code) {
    case "UNAUTHORIZED":
    case "FORBIDDEN":
      return status === 403 && why
        ? why
        : "This app isn't allowed to use the agents service right now. The operator needs to fix the server's access token.";
    case "NOT_FOUND":
      return "We couldn't find that. It may have been removed, or the link is wrong.";
    case "ALREADY_DECIDED":
      return "Someone already decided this one.";
    case "MATCHING_FEE_OFF":
      return "Paid auto-matching is switched off on this server.";
    case "NO_LETTER":
      return "The letter isn't ready yet. Try again once the recovery agent has written it.";
    case "BAD_JSON":
      return "The agents couldn't read the request. Reload the page and try again.";
  }
  if (code.startsWith("EVIDENCE_")) {
    return why
      ? `The bank-proof service couldn't finish this: ${why}`
      : "The bank-proof service couldn't finish this. Try again in a minute.";
  }
  if (/waiting for contracts/i.test(detail ?? "")) return "The contracts aren't connected yet, so this step can't run.";
  if (status === 409) return why ? `This step isn't possible right now. ${why}` : "This step isn't possible at this stage of the trade.";
  if (status === 400 || status === 422) return why ? `The agents didn't accept this: ${why}` : "The agents didn't accept these details. Check them and try again.";
  if (status === 429) return "The agents are busy. Wait a few seconds and try again.";
  if (status === 502 || status === 503 || status === 504) {
    return "The agents service is starting up or briefly down. Try again in a minute.";
  }
  if (status >= 500) return "The agents ran into a problem and couldn't finish this. Try again in a moment.";
  return why ?? "The agents couldn't do this. Try again in a moment.";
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
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      throw new AgentsApiError(504, "AGENTS_TIMEOUT", `The agents service took too long to answer (over ${TIMEOUT_MS / 1000} s). Try again in a moment.`);
    }
    throw new AgentsApiError(503, "AGENTS_UNAVAILABLE", "Can't reach the agents service. It may be starting up; try again in a minute.");
  }

  const body = (await res.json().catch(() => undefined)) as unknown;
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string } } | undefined)?.error;
    // A gateway in front of the agents (e.g. a sleeping host) answers with no JSON body: name it by its status.
    const code = err?.code ?? (res.status >= 502 && res.status <= 504 ? "AGENTS_UNAVAILABLE" : `HTTP_${res.status}`);
    throw new AgentsApiError(res.status, code, messageFor(res.status, code, err?.message));
  }
  return body as T;
}
