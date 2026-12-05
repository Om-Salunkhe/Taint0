"use client";

import { useQuery } from "@tanstack/react-query";
import type { PoolOverviewResponse } from "@taintzero/types";
import { getJson } from "./http";

/** The three insurer pools, combined and per insurer. */
export function usePoolOverview() {
  return useQuery<PoolOverviewResponse>({
    queryKey: ["pool"],
    queryFn: () => getJson("/api/pool", "Could not load the pools"),
    refetchInterval: 10_000,
  });
}
