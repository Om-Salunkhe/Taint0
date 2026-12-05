"use client";

import { useQuery } from "@tanstack/react-query";
import type { PoolOverviewResponse } from "@taintzero/types";
import { getJson, poll } from "./http";

/** The three insurer pools, combined and per insurer. */
export function usePoolOverview() {
  return useQuery<PoolOverviewResponse>({
    queryKey: ["pool"],
    queryFn: () => getJson("/api/pools", "Could not load the pools"),
    refetchInterval: poll(10_000),
  });
}
