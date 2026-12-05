import type { InsurerKey, PoolInsurerRow, PoolOverviewResponse } from "@taintzero/types";
import { toAgentsDashboard, type RawAgentsResponse } from "@/lib/adapters/agents";
import { agentsFetch } from "@/server/agents";
import { ok, route } from "@/server/api";
import { KEYS, TTL, memo } from "@/server/memo";
import { DEPLOYMENT, INSURER_KEYS, poolOnChain, settle } from "@/server/contracts";

export const dynamic = "force-dynamic";

const round1 = (n: number) => Math.round(n * 10) / 10;
const sum = (xs: (number | null)[]) => (xs.some((x) => x === null) ? null : xs.reduce<number>((s, x) => s + (x ?? 0), 0));

/**
 * The three insurer pools. Balances and caps are read from the pool contracts, so this page works while the agents
 * are down; fees earned, claims paid and policy counts are the agents' records and are null without them.
 */
export const GET = route(async (request) => {
  const [pools, agents] = await Promise.all([
    Promise.all(INSURER_KEYS.map((k) => settle(poolOnChain(k)))),
    settle(memo(KEYS.agentsDashboard, TTL.live, () => agentsFetch<RawAgentsResponse>("/agents")).then(toAgentsDashboard)),
  ]);
  const dashboard = agents.value;

  const insurers: PoolInsurerRow[] = INSURER_KEYS.map((key: InsurerKey, i) => {
    const onChain = pools[i]!;
    const p = onChain.value;
    const view = dashboard?.insurers.find((x) => x.key === key);
    return {
      key,
      name: view?.name ?? key[0]!.toUpperCase() + key.slice(1),
      ens: DEPLOYMENT.insurers[key]?.ens ?? view?.ens ?? "",
      pool: p && {
        balanceUsdc: p.balanceUsdc,
        promisedUsdc: p.reservedUsdc,
        utilizationPct: p.balanceUsdc > 0 ? round1((p.reservedUsdc / p.balanceUsdc) * 100) : 0,
        source: "contract",
        poolId: DEPLOYMENT.pools[key],
      },
      poolError: onChain.error,
      stopLinePct: p?.stopLinePct ?? null,
      limits: p && { maxTotalUsdc: p.maxTotalUsdc, maxPerTradeUsdc: p.maxPerTradeUsdc },
      feesEarnedUsdc: view?.scorecard.feesEarnedUsdc ?? null,
      claimsPaidUsdc: view?.scorecard.claimsPaidUsdc ?? null,
    };
  });

  const readable = insurers.flatMap((r) => (r.pool ? [r.pool] : []));
  const balanceUsdc = readable.reduce((s, p) => s + p.balanceUsdc, 0);
  const promisedUsdc = readable.reduce((s, p) => s + p.promisedUsdc, 0);
  const body: PoolOverviewResponse = {
    network: DEPLOYMENT.network,
    agentsAvailable: !!dashboard,
    totals: {
      balanceUsdc,
      promisedUsdc,
      utilizationPct: balanceUsdc > 0 ? round1((promisedUsdc / balanceUsdc) * 100) : 0,
      feesEarnedUsdc: sum(insurers.map((r) => r.feesEarnedUsdc)),
      claimsPaidUsdc: sum(insurers.map((r) => r.claimsPaidUsdc)),
      activePolicies: dashboard?.totals.activePolicies ?? null,
      totalPolicies: dashboard?.totals.totalPolicies ?? null,
    },
    insurers,
    // InsurancePool.deposit/withdraw are onlyOwner (packages/contracts); staking is PLAN build step 4.
    depositsOpen: false,
  };
  return ok(request, body, "revalidate");
});
