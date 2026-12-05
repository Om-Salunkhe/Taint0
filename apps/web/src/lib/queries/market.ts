"use client";

import { useQuery } from "@tanstack/react-query";
import type {
  DecisionEvent,
  DecisionFeedResponse,
  MarketOverviewResponse,
} from "@taintzero/types";

export interface FeedFilters {
  search?: string;
  agent?: string;
  tier?: string;
  event?: string;
  limit?: number;
}

export function useMarketOverview() {
  return useQuery<MarketOverviewResponse>({
    queryKey: ["market", "overview"],
    queryFn: async () => {
      const res = await fetch("/api/agents");
      if (!res.ok) throw new Error("Failed to load market overview");
      const data = (await res.json()) as MarketOverviewResponse;
      return {
        stats: data.stats,
        pools: data.pools,
      };
    },
    staleTime: 30000,
  });
}

export function useLiveDecisionFeed(filters: FeedFilters = {}, isLive = true) {
  return useQuery<DecisionFeedResponse>({
    queryKey: ["market", "feed", filters],
    queryFn: async () => {
      const res = await fetch("/api/agents");
      if (!res.ok) throw new Error("Failed to load decision feed");
      const data = (await res.json()) as {
        decisions: DecisionEvent[];
      };
      const events: DecisionEvent[] = data.decisions ?? [];
      return {
        events: events.slice(0, filters.limit ?? 50),
        total: events.length,
      };
    },
    refetchInterval: isLive ? 4000 : false,
  });
}
