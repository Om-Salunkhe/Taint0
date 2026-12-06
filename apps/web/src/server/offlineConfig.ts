// The order form's settings for when the agents can't be reached. They come from the same config/agents.json the
// agents serve at GET /config (read at build time, as the landing page does) and the deployment file, so the form can
// still be filled in and previewed. They are marked `agentsOnline: false`: the UI blocks every submit until the agents
// answer again, so nothing here ever decides a price, a quote or a trade.

import type { InsurerKey, InsurerTerms, RiskGroup, TradeConfig } from "@taintzero/types";
import config from "../../../agents/config/agents.json";
import { DEPLOYMENT } from "./contracts";

type AgentsConfig = Omit<TradeConfig, "coverDuration" | "claimGraceHours" | "contracts" | "insurers" | "agentsOnline"> & {
  durationBaseDays: number;
  insurers: Omit<InsurerTerms, "pool">[];
};

/** What GET /config would answer, built from the agents' settings file (mirrors apps/agents/src/api.ts `/config`). */
export function bundledAgentsConfig(): AgentsConfig {
  const p = config.pricing;
  return {
    network: DEPLOYMENT.network,
    chainId: DEPLOYMENT.chainId,
    token: { symbol: "USDC", tokenId: DEPLOYMENT.usdc.tokenId, decimals: DEPLOYMENT.usdc.decimals },
    contractsReady: Boolean(DEPLOYMENT.escrow && DEPLOYMENT.policyManager),
    coverLevels: p.coverTiers,
    durationBaseDays: p.durationBaseDays,
    quoteWindowSeconds: config.quoteWindowSeconds,
    seller: config.seller,
    escrow: config.escrow,
    feeBps: { floor: p.feeFloorBps, cap: p.feeCapBps },
    lockBpsByGroup: p.lockBpsByGroup as Record<RiskGroup, number>,
    groups: p.groups as Record<RiskGroup, { label: string; pdStart: number }>,
    insurers: (Object.entries(config.insurers) as [InsurerKey, (typeof config.insurers)[InsurerKey]][]).map(([key, i]) => ({
      key,
      name: i.name,
      ens: i.ens,
      style: i.style as InsurerTerms["style"],
      groups: i.groups as RiskGroup[],
      tiersByGroup: i.tiersByGroup as InsurerTerms["tiersByGroup"],
      stopLinePct: i.stopLinePct,
      perTradeLimitInr: i.perTradeLimitInr,
      approvalAboveInr: i.approvalAboveInr,
    })),
    recovery: config.recovery,
    // Which models run is set in the agents' environment, not the file: unknown while they are offline.
    models: { insurer: "", recovery: "" },
    // The bounds the agents' POST /trades accepts (apps/agents/src/api.ts); only shape the offline preview.
    tradeLimits: { maxAmountInr: 10_000_000, maxAmountUsdc: 1_000_000, maxCoverHours: 24 * 365 },
  };
}
