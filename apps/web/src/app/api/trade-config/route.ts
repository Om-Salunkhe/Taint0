import type { InsurerTerms, TradeConfig } from "@taintzero/types";
import { AgentsApiError, agentsFetch } from "@/server/agents";
import { bundledAgentsConfig } from "@/server/offlineConfig";
import { ok, route } from "@/server/api";
import { memo, TTL } from "@/server/memo";
import { DEPLOYMENT, poolOnChain, policyRules, settle } from "@/server/contracts";

export const dynamic = "force-dynamic";

/** What the agents serve from config/agents.json (agents API `GET /config`). */
type AgentsConfig = Omit<TradeConfig, "coverDuration" | "claimGraceHours" | "contracts" | "insurers" | "agentsOnline"> & {
  durationBaseDays: number;
  insurers: Omit<InsurerTerms, "pool">[];
};

/** The agents' settings, or, when the agents are down, the settings file they run from (marked offline). */
async function agentsConfig(): Promise<{ config: AgentsConfig; online: boolean; error?: string }> {
  try {
    return { config: await memo("agents-config", TTL.agentsConfig, () => agentsFetch<AgentsConfig>("/config")), online: true };
  } catch (err) {
    // Only an outage falls back; a real answer (a 4xx about this request) is passed on as it is.
    if (!(err instanceof AgentsApiError) || (err.status < 500 && err.status !== 401 && err.status !== 403)) throw err;
    return { config: bundledAgentsConfig(), online: false, error: err.message };
  }
}

/**
 * The order form's settings: the agents' settings from GET /config, the contracts' rules read from the chain. With
 * the agents down it still answers, from their settings file, with `agentsOnline: false`, so the form stays usable as
 * a preview and only submitting is blocked.
 */
export const GET = route(async (request) => {
  const [{ config: agents, online, error }, rules, pools] = await Promise.all([
    agentsConfig(),
    settle(policyRules()),
    Promise.all(Object.keys(DEPLOYMENT.pools).map(async (k) => [k, await settle(poolOnChain(k as InsurerTerms["key"]))] as const)),
  ]);
  const poolBy = Object.fromEntries(pools);
  const { durationBaseDays, ...rest } = agents;
  const body: TradeConfig = {
    ...rest,
    coverDuration: {
      minHours: rules.value?.minCoverHours ?? null,
      maxHours: rules.value?.maxCoverHours ?? null,
      baseDays: durationBaseDays,
    },
    claimGraceHours: rules.value?.claimGraceHours ?? null,
    insurers: agents.insurers.map((i) => {
      const p = poolBy[i.key]?.value;
      return { ...i, pool: p ? { maxTotalUsdc: p.maxTotalUsdc, maxPerTradeUsdc: p.maxPerTradeUsdc, stopLinePct: p.stopLinePct } : null };
    }),
    contracts: {
      escrow: DEPLOYMENT.escrow,
      policyManager: DEPLOYMENT.policyManager,
      buyerLock: DEPLOYMENT.buyerLock,
      pools: DEPLOYMENT.pools,
    },
    agentsOnline: online,
    ...(error ? { agentsError: error } : {}),
  };
  // Settings change only on a redeploy: the browser may reuse them for a minute. An offline answer must not be reused.
  return ok(request, body, online ? { maxAge: 60 } : "revalidate");
});
