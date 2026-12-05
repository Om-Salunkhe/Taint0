"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgentsDashboardResponse, InsurerApproval } from "@taintzero/types";

async function readError(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => undefined)) as { error?: string } | undefined;
  return body?.error ?? fallback;
}

export function useAgentsDashboard() {
  return useQuery<AgentsDashboardResponse>({
    queryKey: ["agents", "dashboard"],
    queryFn: async () => {
      const res = await fetch("/api/agents");
      if (!res.ok) throw new Error(await readError(res, "Failed to fetch the agents"));
      return (await res.json()) as AgentsDashboardResponse;
    },
    refetchInterval: 5000,
  });
}

export interface ApprovalDecisionInput {
  approvalId: string;
  decision: "approve" | "reject";
}

/** Approve or reject a trade an insurer held for a person's approval. */
export function useApprovalDecision() {
  const queryClient = useQueryClient();

  return useMutation<
    { approval: InsurerApproval; dashboard: AgentsDashboardResponse },
    Error,
    ApprovalDecisionInput
  >({
    mutationFn: async (input) => {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error(await readError(res, "Failed to record the decision"));
      return (await res.json()) as { approval: InsurerApproval; dashboard: AgentsDashboardResponse };
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["agents", "dashboard"], data.dashboard);
    },
  });
}
