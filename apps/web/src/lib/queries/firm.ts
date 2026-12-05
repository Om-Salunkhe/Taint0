"use client";

import { useQuery } from "@tanstack/react-query";
import type { FirmOverviewResponse } from "@taintzero/types";

export function useFirmOverview() {
  return useQuery<FirmOverviewResponse>({
    queryKey: ["firm", "overview"],
    queryFn: async () => {
      const res = await fetch("/api/firm");
      if (!res.ok) throw new Error("Failed to load firm overview");
      return (await res.json()) as FirmOverviewResponse;
    },
    staleTime: 60_000,
  });
}
