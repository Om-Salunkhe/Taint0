"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CreateTradeInput,
  CreateTradeResponse,
  TradeDetail,
  TradesListResponse,
} from "@taintzero/types";
import { getJson, postJson } from "./http";

export function useTradesList() {
  return useQuery<TradesListResponse>({
    queryKey: ["trades", "list"],
    queryFn: () => getJson("/api/trades", "Failed to fetch trades"),
    refetchInterval: 10_000,
  });
}

/** Stages where an agent or a proof is working and the trade changes without the user: poll faster. */
const BUSY = new Set(["bank_check", "quoting", "escrow", "payment", "hold"]);

export function useTradeDetail(tradeId: string) {
  return useQuery<TradeDetail>({
    queryKey: ["trade", tradeId],
    queryFn: () => getJson(`/api/trades/${encodeURIComponent(tradeId)}`, "Failed to fetch the trade"),
    enabled: Boolean(tradeId),
    refetchInterval: (q) => (q.state.data && !BUSY.has(q.state.data.stage) ? 15_000 : 3_000),
  });
}

export function useCreateTrade() {
  const queryClient = useQueryClient();
  return useMutation<CreateTradeResponse, Error, CreateTradeInput>({
    mutationFn: (input) => postJson("/api/trades", input, "Could not open the trade"),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["trades", "list"] }),
  });
}

export type TradeActionInput =
  | { action: "set_cover"; coverPct: number }
  | { action: "approve_cover" | "requote" | "retry_claim" | "repay" | "recheck_hold" }
  | { action: "buyer_payment" | "seller_payment"; utr?: string }
  | { action: "report_hold"; utr: string }
  | { action: "write_off"; approvedBy: string };

export interface TradeActionResult {
  trade: TradeDetail;
  /** The proof page to open, when the action started a proof. */
  verificationUrl?: string;
}

export function useTradeAction(tradeId: string) {
  const queryClient = useQueryClient();
  return useMutation<TradeActionResult, Error, TradeActionInput>({
    mutationFn: (input) => postJson(`/api/trades/${encodeURIComponent(tradeId)}`, input, "The step failed"),
    onSuccess: (data) => {
      queryClient.setQueryData(["trade", tradeId], data.trade);
      void queryClient.invalidateQueries({ queryKey: ["trades", "list"] });
      void queryClient.invalidateQueries({ queryKey: ["agents", "dashboard"] });
    },
  });
}
