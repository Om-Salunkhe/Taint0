"use client";

import { useQuery } from "@tanstack/react-query";
import type { TradeConfig } from "@taintzero/types";
import { getJson } from "./http";

/** The order form's settings, from the agents (config/agents.json and the contracts). */
export function useTradeConfig() {
  return useQuery<TradeConfig>({
    queryKey: ["trade-config"],
    queryFn: () => getJson("/api/trade-config", "Could not load the trade settings"),
    staleTime: 60_000,
  });
}
