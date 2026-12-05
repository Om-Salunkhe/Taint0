"use client";

import { useQuery } from "@tanstack/react-query";
import type { TradeBuilderConfig } from "@taintzero/types";

/** Order form config served by the API. Rarely changes, so it is cached for the session. */
export function useTradeBuilderConfig() {
  return useQuery<TradeBuilderConfig>({
    queryKey: ["trade-config"],
    queryFn: async () => {
      const res = await fetch("/api/trade-config");
      if (!res.ok) throw new Error("Failed to load trade config");
      return (await res.json()) as TradeBuilderConfig;
    },
    staleTime: 5 * 60_000,
  });
}
