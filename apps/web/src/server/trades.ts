// Reading one trade, shared by GET /api/trades/{id}, its actions (which return the fresh trade and check If-Match) and
// its share image. The agents run the workflow; the contracts hold the money. Both are read at once: with the agents
// up, the contracts' facts replace the agents' copy; with the agents down, the trade is built from the contracts alone
// (when it has a policy), and only what the agents know is missing.

import type { ChainTrade, ReadValue, TradeDetail } from "@taintzero/types";
import { chainOnlyTradeDetail, toTradeDetail, type RawTradeDetail } from "@/lib/adapters/trades";
import { AgentsApiError, agentsFetch } from "./agents";
import { chainTrade } from "./chainTrades";
import { settle } from "./contracts";

export const TRADE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** An agents failure that says nothing about the trade itself: they are down, slow or misconfigured. */
const agentsDown = (err: unknown) =>
  err instanceof AgentsApiError && (err.status >= 500 || err.status === 401 || err.status === 403);

export async function loadTrade(id: string): Promise<TradeDetail> {
  const [agents, chain] = await Promise.all([
    agentsFetch<RawTradeDetail>(`/trades/${encodeURIComponent(id)}`).then(
      (raw) => ({ ok: true as const, raw }),
      (err: unknown) => ({ ok: false as const, err }),
    ),
    settle(chainTrade(id)),
  ]);
  if (agents.ok) return toTradeDetail(agents.raw, chain as ReadValue<ChainTrade>);
  // The agents are down, or lost a trade the contracts still hold: show what the contracts know.
  const onChain = chain.value?.policy ? chain.value : null;
  if (onChain && (agentsDown(agents.err) || (agents.err instanceof AgentsApiError && agents.err.status === 404))) {
    return chainOnlyTradeDetail(id, onChain);
  }
  throw agents.err;
}
