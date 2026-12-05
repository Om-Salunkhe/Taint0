"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BuyerListing, BuyerMatch, CreateListingInput, CreateListingResponse } from "@taintzero/types";
import { getJson, postJson } from "./http";

export function useListings() {
  return useQuery<{ listings: BuyerListing[] }>({
    queryKey: ["listings"],
    queryFn: () => getJson("/api/listings", "Could not load the buyer listings"),
    refetchInterval: (q) => (q.state.data?.listings.some((l) => l.status === "proving") ? 3_000 : 15_000),
  });
}

export function useCreateListing() {
  const queryClient = useQueryClient();
  return useMutation<CreateListingResponse, Error, CreateListingInput>({
    mutationFn: (input) => postJson("/api/listings", input, "Could not list you"),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["listings"] }),
  });
}

/** The best listed buyers for a sale; only asked when the form has a sale to match. */
export function useMatches(sale: { amountUsdc: number; coverPct: number; coverHours: number } | null) {
  return useQuery<{ matches: BuyerMatch[] }>({
    queryKey: ["matches", sale],
    queryFn: () =>
      getJson(
        `/api/matches?${new URLSearchParams({
          amountUsdc: String(sale!.amountUsdc),
          coverPct: String(sale!.coverPct),
          coverHours: String(sale!.coverHours),
        })}`,
        "Could not load matching buyers",
      ),
    enabled: sale !== null,
    staleTime: 15_000,
  });
}
