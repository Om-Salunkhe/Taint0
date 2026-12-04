"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgentsDashboardResponse } from "@taintzero/types";

export interface AgentActionInput {
  action: "save_guardrails" | "toggle_pause" | "approve_trade" | "reject_trade";
  poolEns?: string;
  exposureCapPct?: number;
  perTradeLimitInr?: number;
  feeFloorPct?: number;
  approvalId?: string;
}

export function useAgentsDashboard() {
  return useQuery<AgentsDashboardResponse>({
    queryKey: ["agents", "dashboard"],
    queryFn: async () => {
      const res = await fetch("/api/agents");
      if (!res.ok) throw new Error("Failed to fetch agents dashboard");
      return (await res.json()) as AgentsDashboardResponse;
    },
    refetchInterval: 4000,
  });
}

export function useAgentAction() {
  const queryClient = useQueryClient();

  return useMutation<
    { success: boolean; txHash: string; dashboard: AgentsDashboardResponse },
    Error,
    AgentActionInput
  >({
    mutationFn: async (input) => {
      const res = await fetch("/api/agents", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error("Failed to update agent");
      return (await res.json()) as {
        success: boolean;
        txHash: string;
        dashboard: AgentsDashboardResponse;
      };
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["agents", "dashboard"], data.dashboard);
    },
  });
}
