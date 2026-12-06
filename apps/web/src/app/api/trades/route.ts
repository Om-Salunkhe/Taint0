import { z } from "zod";
import type { CreateTradeResponse, InsurerKey, TradeStage, TradeSummary } from "@taintzero/types";
import { chainOnlySummary, toTradeSummaries, withChainStatus, type RawTradesList } from "@/lib/adapters/trades";
import { chainTradeSummary, policyStatuses, tradeKey } from "@/server/chainTrades";
import { INSURER_KEYS, settle } from "@/server/contracts";
import { UPI_ID } from "@/lib/schemas/trade";
import { AgentsApiError, agentsFetch } from "@/server/agents";
import { forgetLive } from "@/server/memo";
import { Paging, created, idempotent, page, parseBody, parseQuery, route, sortBy, sortParam } from "@/server/api";

export const dynamic = "force-dynamic";

const STAGES = [
  "bank_check",
  "quoting",
  "approval",
  "escrow",
  "payment",
  "covered",
  "hold",
  "claimed",
  "repaid",
  "closed",
] as const satisfies readonly TradeStage[];

const ListQuery = z.object({
  /** Comma-separated stages, e.g. `stage=quoting,payment`. */
  stage: z
    .string()
    .transform((s) => s.split(",").map((x) => x.trim()))
    .pipe(z.array(z.enum(STAGES, { errorMap: () => ({ message: `stage is one of: ${STAGES.join(", ")}` }) })))
    .optional(),
  waitingOn: z.enum(["seller", "buyer"], { errorMap: () => ({ message: "waitingOn is seller or buyer" }) }).optional(),
  /** Matches the start or any part of the trade ID, case-insensitive. */
  q: z.string().trim().max(64).optional(),
  sort: sortParam(["createdAt", "amountUsdc", "amountInr"], "-createdAt"),
  ...Paging,
});

const sortKey = {
  createdAt: (t: TradeSummary) => t.createdAt,
  amountUsdc: (t: TradeSummary) => t.amountUsdc,
  amountInr: (t: TradeSummary) => t.amountInr,
};

/** The most trades listed from the contracts alone, while the agents are down. */
const CHAIN_ONLY_MAX = 100;

/**
 * The trades: the agents' list (the only one with trades not yet insured), each row checked against the contracts'
 * events (`syncing`). With the agents down, the trades that have a policy, from the contracts alone, and
 * `X-Agents-Online: false`.
 */
async function listTrades(): Promise<{ trades: TradeSummary[]; agentsOnline: boolean }> {
  const [agents, statuses] = await Promise.all([
    agentsFetch<RawTradesList>("/trades").then(
      (raw) => ({ ok: true as const, raw }),
      (err: unknown) => ({ ok: false as const, err }),
    ),
    settle(policyStatuses()),
  ]);
  if (agents.ok) {
    const rows = toTradeSummaries(agents.raw);
    const s = statuses.value;
    // Without the contracts' events nothing is compared; the rows stand as the agents give them.
    if (!s) return { trades: rows.map(({ sellerPhase: _, ...t }) => t), agentsOnline: true };
    return { trades: withChainStatus(rows, (id) => s.get(tradeKey(id).toLowerCase())), agentsOnline: true };
  }
  const down = agents.err instanceof AgentsApiError && (agents.err.status >= 500 || agents.err.status === 401 || agents.err.status === 403);
  if (!down || !statuses.value) throw agents.err;
  const onChain = [...statuses.value.values()]
    .filter((x): x is typeof x & { tradeId: string } => Boolean(x.tradeId))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, CHAIN_ONLY_MAX);
  const rows = await Promise.all(
    onChain.map(async ({ tradeId, at }) => {
      const c = await settle(chainTradeSummary(tradeId));
      return c.value?.policy ? chainOnlySummary(tradeId, c.value, at) : null;
    }),
  );
  return { trades: rows.filter((r): r is TradeSummary => r !== null), agentsOnline: false };
}

export const GET = route(async (request) => {
  const q = parseQuery(request, ListQuery);
  const { trades: all, agentsOnline } = await listTrades();
  let trades = all;
  if (q.stage) trades = trades.filter((t) => q.stage!.includes(t.stage));
  if (q.waitingOn) trades = trades.filter((t) => t.waitingOn === q.waitingOn);
  if (q.q) trades = trades.filter((t) => t.id.toLowerCase().includes(q.q!.toLowerCase()));
  return page(request, sortBy(trades, sortKey[q.sort.field], q.sort.desc), q.limit, q.offset, {
    "X-Agents-Online": String(agentsOnline),
  });
});

// The agents API checks the bounds again (apps/agents/src/api.ts, StartTrade); these stop obvious mistakes early.
const CreateTrade = z.object({
  amountUsdc: z.number({ required_error: "amountUsdc is required" }).positive("amountUsdc must be above 0"),
  amountInr: z.number({ required_error: "amountInr is required" }).positive("amountInr must be above 0"),
  coverHours: z.number({ required_error: "coverHours is required" }).positive("coverHours must be above 0"),
  coverPct: z.number().int().positive().optional(),
  leadInsurer: z.enum(INSURER_KEYS as [InsurerKey, ...InsurerKey[]]).optional(),
  buyerName: z.string().trim().min(1).max(120).optional(),
  sellerUpiId: z
    .string({ required_error: "sellerUpiId is required" })
    .trim()
    .max(100)
    .regex(UPI_ID, "sellerUpiId must be a UPI ID like name@bank"),
  sellerUpiName: z.string().trim().min(1).max(60).optional(),
});

/**
 * Opens a trade: the buyer's agent starts the buyer's bank proof and returns its page. The agents choose the trade ID
 * and may cut the sale so the fees fit the seller's balance (`reduced`). The trade is the long-running job: follow it
 * at the Location URL. Send an Idempotency-Key so a retried request can't open a second trade.
 */
export const POST = route(async (request) => {
  const text = await request.text();
  return idempotent(request, text, async () => {
    const input = parseBody(text, CreateTrade);
    const trade = await agentsFetch<CreateTradeResponse>("/trades", { method: "POST", body: input });
    forgetLive();
    return created(trade, `/api/trades/${encodeURIComponent(trade.tradeId)}`);
  });
});
