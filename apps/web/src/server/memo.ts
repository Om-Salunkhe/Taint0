// A small server-side cache for reads that many requests share (chain reads, the agents' settings). Each key keeps its
// last good value for `ttlMs`, and calls made while a read is in flight share it, so ten browser tabs polling at once
// make one RPC call, not ten. Failures are never cached: the next call tries again.

interface Entry<T> {
  value?: T;
  expires: number;
  ttlMs: number;
  pending?: Promise<T>;
}

// On globalThis so every route (and dev hot reloads) share one cache in this server process.
const store = globalThis as typeof globalThis & { __taintzeroMemo?: Map<string, Entry<unknown>> };
const entries = (store.__taintzeroMemo ??= new Map<string, Entry<unknown>>());

export function memo<T>(key: string, ttlMs: number, read: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = entries.get(key) as Entry<T> | undefined;
  if (hit?.pending) return hit.pending;
  if (hit && "value" in hit && hit.expires > now) return Promise.resolve(hit.value as T);

  const pending: Promise<T> = read().then(
    (value) => {
      // Skip the write if the key was forgotten (a write happened) while this read was in flight.
      if (entries.get(key)?.pending === pending) entries.set(key, { value, ttlMs, expires: Date.now() + ttlMs });
      return value;
    },
    (err: unknown) => {
      if (entries.get(key)?.pending === pending) entries.delete(key);
      throw err;
    },
  );
  entries.set(key, { ttlMs, expires: 0, pending });
  return pending;
}

/** Drops every live read (balances, pools, the agents' dashboard) after a write that may change them. */
export function forgetLive(): void {
  for (const [key, entry] of entries) if (entry.ttlMs <= TTL.live) entries.delete(key);
}

/** Keys shared by more than one route. */
export const KEYS = { agentsDashboard: "agents-dashboard" } as const;

/** How long each kind of read may be reused. */
export const TTL = {
  /** Contract settings an admin changes rarely: cover length range, claim grace. */
  rules: 5 * 60_000,
  /** The agents' config/agents.json, fixed while they run. */
  agentsConfig: 60_000,
  /** Live balances and pool state: just long enough to merge bursts of polls. */
  live: 5_000,
} as const;
