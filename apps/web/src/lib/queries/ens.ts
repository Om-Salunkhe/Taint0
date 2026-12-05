"use client";

import { useQuery } from "@tanstack/react-query";
import type { EnsIdentitiesResponse } from "@taintzero/types";
import { getJson, poll } from "./http";

/** The agents' ENS names under taintzero.eth, verified live. Changes rarely: refreshes every minute. */
export function useEnsIdentities() {
  return useQuery<EnsIdentitiesResponse>({
    queryKey: ["ens", "identities"],
    queryFn: () => getJson<EnsIdentitiesResponse>("/api/ens", "Could not load the agents' ENS names"),
    refetchInterval: poll(60_000),
    staleTime: 30_000,
  });
}
