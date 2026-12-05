// Reading one trade, shared by GET /api/trades/{id} and its actions (which return the fresh trade and check If-Match).

import type { TradeDetail } from "@taintzero/types";
import { toTradeDetail, type RawTradeDetail } from "@/lib/adapters/trades";
import { agentsFetch } from "./agents";

export const TRADE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export async function loadTrade(id: string): Promise<TradeDetail> {
  return toTradeDetail(await agentsFetch<RawTradeDetail>(`/trades/${encodeURIComponent(id)}`));
}
