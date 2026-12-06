"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { BuyerListing, BuyerMatch, CreateListingInput, CreateListingResponse, CreateTradeResponse, InsurerKey } from "@taintzero/types";
import { getJson, getPage, newIdempotencyKey, poll, postJson } from "./http";

export function useListings() {
  return useQuery<{ listings: BuyerListing[]; total: number }>({
    queryKey: ["listings"],
    queryFn: async () => {
      const { items, total } = await getPage<BuyerListing>("/api/listings?limit=100", "Couldn't load buyer listings");
      return { listings: items, total };
    },
    // Fast while a buyer's bank check is in progress, slow otherwise.
    refetchInterval: poll((q) => (q.state.data?.listings.some((l) => l.status === "proving") ? 3_000 : 15_000)),
  });
}

export function useCreateListing() {
  const queryClient = useQueryClient();
  return useMutation<CreateListingResponse, Error, CreateListingInput>({
    mutationFn: (input) => postJson("/api/listings", input, "Couldn't create your listing", { idempotencyKey: newIdempotencyKey() }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["listings"] }),
  });
}

/** `value`, once it has stopped changing for `ms`. */
function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

type Sale = { amountUsdc: number; coverPct: number; coverHours: number };

type MatchedTrade = Omit<CreateTradeResponse, "verificationUrl"> & { verificationUrl?: string };

/** The seller picks a listed buyer: starts the trade in that buyer's wallet, at the buyer's price. */
export function useTradeWithBuyer() {
  const queryClient = useQueryClient();
  return useMutation<MatchedTrade, Error, { listingId: string; amountUsdc: number; coverHours: number; coverPct?: number; leadInsurer?: InsurerKey; sellerUpiId: string; sellerUpiName?: string }>({
    mutationFn: ({ listingId, ...sale }) =>
      postJson(`/api/matches/${encodeURIComponent(listingId)}/trade`, sale, "Could not start the trade with this buyer", {
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["matches"] });
      void queryClient.invalidateQueries({ queryKey: ["listings"] });
      void queryClient.invalidateQueries({ queryKey: ["trades", "list"] });
    },
  });
}

/**
 * The best listed buyers for a sale; only asked when the form has a sale to match, and only once typing pauses, so
 * entering "1250" doesn't send four requests. The last list stays on screen while the next one loads.
 */
export function useMatches(input: Sale | null) {
  // Debounce on a string so a new-but-equal object doesn't restart the timer.
  const key = input ? `${input.amountUsdc}|${input.coverPct}|${input.coverHours}` : "";
  const settledKey = useDebounced(key, 400);
  const sale: Sale | null = settledKey
    ? (([amountUsdc, coverPct, coverHours]) => ({ amountUsdc, coverPct, coverHours }))(settledKey.split("|").map(Number))
    : null;
  return useQuery<BuyerMatch[]>({
    queryKey: ["matches", settledKey],
    queryFn: () =>
      getJson(
        `/api/matches?${new URLSearchParams({
          amountUsdc: String(sale!.amountUsdc),
          coverPct: String(sale!.coverPct),
          coverHours: String(sale!.coverHours),
        })}`,
        "Couldn't load matching buyers",
      ),
    enabled: sale !== null,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });
}
