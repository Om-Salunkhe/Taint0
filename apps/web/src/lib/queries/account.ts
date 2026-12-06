"use client";

import { useQuery } from "@tanstack/react-query";
import type { AgentAccountsResponse } from "@taintzero/types";
import { getJson, poll } from "./http";

/** The buyer and seller agents' accounts: balances, the seller's debt and the buyer lock's credit. */
export function useAgentAccounts() {
  return useQuery<AgentAccountsResponse>({
    queryKey: ["accounts"],
    queryFn: () => getJson("/api/accounts", "Couldn't load your balances"),
    refetchInterval: poll(15_000),
  });
}
