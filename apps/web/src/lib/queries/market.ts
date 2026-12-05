"use client";

import { useQuery } from "@tanstack/react-query";
import type { AgentsDashboardResponse, MarketOverviewResponse } from "@taintzero/types";
import { poll } from "./http";
import { AGENTS_DASHBOARD_KEY, fetchAgentsDashboard } from "./agents";

const toOverview = (data: AgentsDashboardResponse): MarketOverviewResponse => ({
  totals: data.totals,
  insurers: data.insurers.map(({ key, name, ens, style }) => ({ key, name, ens, style })),
});

/**
 * The landing page's live numbers. Reads the same cache entry as useAgentsDashboard (the landing page shows both), so
 * `/api/agents` is fetched once, not twice.
 */
export function useMarketOverview() {
  return useQuery<AgentsDashboardResponse, Error, MarketOverviewResponse>({
    queryKey: AGENTS_DASHBOARD_KEY,
    queryFn: fetchAgentsDashboard,
    select: toOverview,
    refetchInterval: poll(30_000),
    staleTime: 20_000,
  });
}
