import type { InsurerKey, InsurerStyle } from "@taintzero/types";
// The landing page never calls the backend. It reads the agents' own settings file at build time, so the numbers
// shown here still have one owner (apps/agents/config/agents.json) and change when that file changes.
import config from "../../../../agents/config/agents.json";

export interface LandingInsurer {
  key: InsurerKey;
  name: string;
  ens: string;
  style: InsurerStyle;
  /** Risk groups it covers, as keys ("A", "B", ...). */
  groupKeys: string[];
  bandPct: number;
  stopLinePct: number;
  fraudCheck: "none" | "sell" | "buy";
}

export const LANDING_INSURERS: LandingInsurer[] = (
  Object.entries(config.insurers) as [InsurerKey, (typeof config.insurers)[InsurerKey]][]
).map(([key, i]) => ({
  key,
  name: i.name,
  ens: i.ens,
  style: i.style as InsurerStyle,
  groupKeys: i.groups,
  bandPct: i.bandPct,
  stopLinePct: i.stopLinePct,
  fraudCheck: i.fraudCheck as LandingInsurer["fraudCheck"],
}));

export const LANDING_FACTS = {
  insurers: LANDING_INSURERS.length,
  coverTiers: config.pricing.coverTiers,
  quoteWindowSeconds: config.quoteWindowSeconds,
  maxFeePct: config.seller.maxFeeBps / 100,
  paymentWindowMinutes: config.escrow.paymentWindowMinutes,
  coverDays: config.pricing.durationBaseDays,
};
