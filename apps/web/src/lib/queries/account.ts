"use client";

import { useQuery } from "@tanstack/react-query";
import type { AgentAccountsResponse } from "@taintzero/types";
import { getJson } from "./http";

/** The buyer and seller agents' accounts: balances, the seller's debt and the buyer lock's credit. */
export function useAgentAccounts() {
  return useQuery<AgentAccountsResponse>({
    queryKey: ["accounts"],
    queryFn: () => getJson("/api/account", "Could not load the accounts"),
    refetchInterval: 15_000,
  });
}
