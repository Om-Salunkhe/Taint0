"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PoolOverviewResponse } from "@taintzero/types";

export interface PoolActionInput {
  action: "deposit" | "withdraw";
  address: string;
  amountUsdc: number;
}

const poolKey = (address?: string) => ["pool", address ?? "anon"] as const;

/** Pool health, APY and risk caps, plus the connected wallet's position. */
export function usePoolOverview(address?: string) {
  return useQuery<PoolOverviewResponse>({
    queryKey: poolKey(address),
    queryFn: async () => {
      const qs = address ? `?address=${encodeURIComponent(address)}` : "";
      const res = await fetch(`/api/pool${qs}`);
      if (!res.ok) throw new Error("Failed to load pool");
      return (await res.json()) as PoolOverviewResponse;
    },
    refetchInterval: 10_000,
  });
}

export function usePoolAction() {
  const queryClient = useQueryClient();

  return useMutation<PoolOverviewResponse, Error, PoolActionInput>({
    mutationFn: async (input) => {
      const res = await fetch("/api/pool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "Pool action failed");
      }
      return (await res.json()) as PoolOverviewResponse;
    },
    onSuccess: (data, input) => {
      queryClient.setQueryData(poolKey(input.address), data);
      void queryClient.invalidateQueries({ queryKey: ["pool"] });
    },
  });
}
