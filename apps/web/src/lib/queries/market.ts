"use client";

import { useQuery } from "@tanstack/react-query";
import type { AgentsDashboardResponse, MarketOverviewResponse } from "@taintzero/types";

/** The landing page's live numbers: the agents' totals and who the insurers are. */
export function useMarketOverview() {
  return useQuery<MarketOverviewResponse>({
    queryKey: ["market", "overview"],
    queryFn: async () => {
      const res = await fetch("/api/agents");
      if (!res.ok) throw new Error("Failed to load market overview");
      const data = (await res.json()) as AgentsDashboardResponse;
      return {
        totals: data.totals,
        insurers: data.insurers.map(({ key, name, ens, style }) => ({ key, name, ens, style })),
      };
    },
    staleTime: 30000,
  });
}
