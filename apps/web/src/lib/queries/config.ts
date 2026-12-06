"use client";

import { useQuery } from "@tanstack/react-query";
import type { TradeConfig } from "@taintzero/types";
import { getJson, poll } from "./http";

/** The order form's settings, from the agents (config/agents.json and the contracts). */
export function useTradeConfig() {
  return useQuery<TradeConfig>({
    queryKey: ["trade-config"],
    queryFn: () => getJson("/api/trade-config", "Couldn't load the trade settings"),
    // Settings change only when the agents or the contracts are redeployed.
    staleTime: 5 * 60_000,
    // While the agents are offline the settings are a preview: check every 15 s so the form unlocks once they're back.
    refetchInterval: poll((q) => (q.state.data && !q.state.data.agentsOnline ? 15_000 : 5 * 60_000)),
  });
}
