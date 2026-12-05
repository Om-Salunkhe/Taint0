"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgentsDashboardResponse, InsurerApproval } from "@taintzero/types";
import { getJson, poll, putJson } from "./http";

export const AGENTS_DASHBOARD_KEY = ["agents", "dashboard"] as const;

export const fetchAgentsDashboard = () => getJson<AgentsDashboardResponse>("/api/agents", "Could not load the insurers");

/**
 * The insurers, pools, quotes and approvals. `live` (the insurer console) polls every 5 s; elsewhere it's background
 * context and refreshes every 30 s. Every page shares one cache entry, so a page never fetches it twice.
 */
export function useAgentsDashboard({ live = false }: { live?: boolean } = {}) {
  return useQuery<AgentsDashboardResponse>({
    queryKey: AGENTS_DASHBOARD_KEY,
    queryFn: fetchAgentsDashboard,
    refetchInterval: poll(live ? 5_000 : 30_000),
    staleTime: live ? 4_000 : 20_000,
  });
}

export interface ApprovalDecisionInput {
  approvalId: string;
  decision: "approve" | "reject";
}

/** Approve or reject a trade an insurer held for a person's approval. */
export function useApprovalDecision() {
  const queryClient = useQueryClient();

  return useMutation<InsurerApproval, Error, ApprovalDecisionInput>({
    mutationFn: ({ approvalId, decision }) =>
      putJson(`/api/approvals/${encodeURIComponent(approvalId)}/decision`, { decision }, "Could not record the decision"),
    // The decision changes the queue and makes the insurer quote again: refresh the dashboard.
    onSettled: () => void queryClient.invalidateQueries({ queryKey: AGENTS_DASHBOARD_KEY }),
  });
}
