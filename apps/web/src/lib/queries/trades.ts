"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ClaimRecord,
  CoverWindowOption,
  PolicyRecord,
  ProofRecord,
  QuoteRecord,
  TradeBuilderConfig,
  TradeRecord,
  TradeSide,
} from "@taintzero/types";

export interface TradeDetailResponse {
  trade: TradeRecord;
  quotes: QuoteRecord[];
  proof: ProofRecord;
  muleProof: ProofRecord;
  policy: PolicyRecord | null;
  claim: ClaimRecord | null;
  protocolMeta: TradeBuilderConfig["protocolMeta"];
}

export interface CreateTradeInput {
  side?: TradeSide;
  sellerId?: string;
  sellerName?: string;
  buyerId?: string;
  amountInr: number;
  rate: number;
  coverWindow: CoverWindowOption;
  tokenSymbol: "USDT" | "USDC";
  upiId: string;
}

export interface TradeActionInput {
  tradeId: string;
  action:
    | "submit_passport"
    | "buy_cover"
    | "simulate_upi"
    | "release_escrow"
    | "file_claim"
    | "close_trade";
  passportCode?: string;
  holdId?: string;
}

async function readApiError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    return data.error ?? fallback;
  } catch {
    return fallback;
  }
}

export function useTradesList(status = "all") {
  return useQuery<{
    trades: TradeRecord[];
    policies: PolicyRecord[];
    claims: ClaimRecord[];
    total: number;
  }>({
    queryKey: ["trades", "list", status],
    queryFn: async () => {
      const res = await fetch(
        `/api/trades?status=${encodeURIComponent(status)}`,
      );
      if (!res.ok) {
        throw new Error(await readApiError(res, "Failed to fetch trades"));
      }
      return (await res.json()) as {
        trades: TradeRecord[];
        policies: PolicyRecord[];
        claims: ClaimRecord[];
        total: number;
      };
    },
  });
}

export function useTradeDetail(tradeId: string) {
  return useQuery<TradeDetailResponse>({
    queryKey: ["trade", tradeId],
    queryFn: async () => {
      const res = await fetch(`/api/trades?id=${encodeURIComponent(tradeId)}`);
      if (!res.ok) {
        throw new Error(
          await readApiError(res, "Failed to fetch trade details"),
        );
      }
      return (await res.json()) as TradeDetailResponse;
    },
    enabled: Boolean(tradeId),
  });
}

export function useCreateTrade() {
  const queryClient = useQueryClient();

  return useMutation<TradeDetailResponse, Error, CreateTradeInput>({
    mutationFn: async (input) => {
      const res = await fetch("/api/trades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        throw new Error(await readApiError(res, "Failed to create trade"));
      }
      return (await res.json()) as TradeDetailResponse;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["trade", data.trade.id], data);
      void queryClient.invalidateQueries({ queryKey: ["trades", "list"] });
    },
  });
}

export function useTradeAction() {
  const queryClient = useQueryClient();

  return useMutation<TradeDetailResponse, Error, TradeActionInput>({
    mutationFn: async (input) => {
      const res = await fetch("/api/trades", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        throw new Error(await readApiError(res, "Failed to update trade"));
      }
      return (await res.json()) as TradeDetailResponse;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["trade", data.trade.id], data);
      void queryClient.invalidateQueries({ queryKey: ["trades", "list"] });
      void queryClient.invalidateQueries({ queryKey: ["agents", "dashboard"] });
    },
    onError: (err, variables) => {
      if (err.message.toLowerCase().includes("not found")) {
        void queryClient.invalidateQueries({
          queryKey: ["trade", variables.tradeId],
        });
        void queryClient.invalidateQueries({ queryKey: ["trades", "list"] });
      }
    },
  });
}
