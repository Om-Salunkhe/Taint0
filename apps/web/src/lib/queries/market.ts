"use client";

import { useQuery } from "@tanstack/react-query";
import type {
  DecisionEvent,
  DecisionFeedResponse,
  LimitsResponse,
  MarketOverviewResponse,
} from "@taintzero/types";
import {
  MOCK_DECISIONS,
  MOCK_LIMITS_DATA,
  MOCK_MARKET_STATS,
  MOCK_UNDERWRITERS,
} from "@/lib/mock/data";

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
      if (!res.ok) {
        return {
          stats: MOCK_MARKET_STATS,
          pools: MOCK_UNDERWRITERS,
        };
      }
      const data = (await res.json()) as {
        stats: typeof MOCK_MARKET_STATS;
        pools: typeof MOCK_UNDERWRITERS;
      };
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
      if (!res.ok) {
        return {
          events: MOCK_DECISIONS.slice(0, filters.limit ?? 50),
          total: MOCK_DECISIONS.length,
        };
      }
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

export function useLimitsData() {
  return useQuery<LimitsResponse>({
    queryKey: ["limits"],
    queryFn: async () => MOCK_LIMITS_DATA,
    staleTime: Infinity,
  });
}
