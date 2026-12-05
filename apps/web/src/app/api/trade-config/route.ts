import type { InsurerTerms, TradeConfig } from "@taintzero/types";
import { agentsFetch } from "@/server/agents";
import { ok, route } from "@/server/api";
import { memo, TTL } from "@/server/memo";
import { DEPLOYMENT, poolOnChain, policyRules, settle } from "@/server/contracts";

export const dynamic = "force-dynamic";

/** What the agents serve from config/agents.json (agents API `GET /config`). */
type AgentsConfig = Omit<TradeConfig, "coverDuration" | "claimGraceHours" | "contracts" | "insurers"> & {
  durationBaseDays: number;
  insurers: Omit<InsurerTerms, "pool">[];
};

/** The order form's settings: the agents' settings from GET /config, the contracts' rules read from the chain. */
export const GET = route(async (request) => {
  const [agents, rules, pools] = await Promise.all([
    memo("agents-config", TTL.agentsConfig, () => agentsFetch<AgentsConfig>("/config")),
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
  };
  // Settings change only on a redeploy: the browser may reuse them for a minute.
  return ok(request, body, { maxAge: 60 });
});
