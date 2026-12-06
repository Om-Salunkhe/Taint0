"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateTradeInput, CreateTradeResponse, TradeDetail, TradeSummary } from "@taintzero/types";
import { HttpError, getJson, getPage, lastEtag, newIdempotencyKey, poll, postJson } from "./http";
import { AGENTS_DASHBOARD_KEY } from "./agents";

/**
 * Trades, newest first. The hub filters and counts on screen, so it asks for the largest page the API serves.
 * `agentsOnline: false`: the agents are down and the list holds only the trades the contracts know.
 */
export function useTradesList() {
  return useQuery<{ trades: TradeSummary[]; total: number; agentsOnline: boolean }>({
    queryKey: ["trades", "list"],
    queryFn: async () => {
      const { items, total, headers } = await getPage<TradeSummary>(
        "/api/trades?sort=-createdAt&limit=100",
        "Couldn't load the trades",
      );
      return { trades: items, total, agentsOnline: headers.get("X-Agents-Online") !== "false" };
    },
    refetchInterval: poll(10_000),
  });
}

const tradeUrl = (id: string) => `/api/trades/${encodeURIComponent(id)}`;

/** Stages where an agent or a proof is working and the trade changes without the user: poll faster. */
const BUSY = new Set(["bank_check", "quoting", "escrow", "payment", "hold"]);

export function useTradeDetail(tradeId: string) {
  return useQuery<TradeDetail>({
    queryKey: ["trade", tradeId],
    queryFn: () => getJson(tradeUrl(tradeId), "Couldn't load the trade"),
    enabled: Boolean(tradeId),
    // Fast while an agent or a proof is working on it, slow once it waits on a person; stops if the trade doesn't exist.
    refetchInterval: poll((q) => (q.state.data && !BUSY.has(q.state.data.stage) ? 15_000 : 3_000)),
  });
}

export function useCreateTrade() {
  const queryClient = useQueryClient();
  return useMutation<CreateTradeResponse, Error, CreateTradeInput>({
    // One key per submit: if the answer is lost and the request is retried, the server won't open a second trade.
    mutationFn: (input) => postJson("/api/trades", input, "Couldn't open the trade", { idempotencyKey: newIdempotencyKey() }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["trades", "list"] });
      void queryClient.invalidateQueries({ queryKey: ["accounts"] });
    },
  });
}

export type TradeActionInput =
  | { action: "set_cover"; coverPct: number }
  | { action: "approve_cover" | "requote" | "retry_claim" | "repay" | "recheck_hold" | "buyer_sent" }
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
    // If-Match: act only on the trade as shown (412 TRADE_CHANGED otherwise). One idempotency key per click.
    mutationFn: (input) =>
      postJson(`${tradeUrl(tradeId)}/actions`, input, "Couldn't complete this step", {
        idempotencyKey: newIdempotencyKey(),
        ifMatch: lastEtag(tradeUrl(tradeId)),
      }),
    onError: (err) => {
      // The trade moved on under the user: show them the new state.
      if (err instanceof HttpError && err.status === 412) void queryClient.invalidateQueries({ queryKey: ["trade", tradeId] });
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["trade", tradeId], data.trade);
      void queryClient.invalidateQueries({ queryKey: ["trades", "list"] });
      void queryClient.invalidateQueries({ queryKey: AGENTS_DASHBOARD_KEY });
      void queryClient.invalidateQueries({ queryKey: ["accounts"] });
    },
  });
}
