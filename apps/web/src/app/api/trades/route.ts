import { z } from "zod";
import type { CreateTradeResponse, TradeStage, TradeSummary } from "@taintzero/types";
import { toTradeSummaries, type RawTradesList } from "@/lib/adapters/trades";
import { UPI_ID } from "@/lib/schemas/trade";
import { agentsFetch } from "@/server/agents";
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

/** The trades the buyer's and seller's agents know. Filter by stage, who acts next or ID; sort; page. */
export const GET = route(async (request) => {
  const q = parseQuery(request, ListQuery);
  let trades = toTradeSummaries(await agentsFetch<RawTradesList>("/trades"));
  if (q.stage) trades = trades.filter((t) => q.stage!.includes(t.stage));
  if (q.waitingOn) trades = trades.filter((t) => t.waitingOn === q.waitingOn);
  if (q.q) trades = trades.filter((t) => t.id.toLowerCase().includes(q.q!.toLowerCase()));
  return page(request, sortBy(trades, sortKey[q.sort.field], q.sort.desc), q.limit, q.offset);
});

// The agents API checks the bounds again (apps/agents/src/api.ts, StartTrade); these stop obvious mistakes early.
const CreateTrade = z.object({
  amountUsdc: z.number({ required_error: "amountUsdc is required" }).positive("amountUsdc must be above 0"),
  amountInr: z.number({ required_error: "amountInr is required" }).positive("amountInr must be above 0"),
  coverHours: z.number({ required_error: "coverHours is required" }).positive("coverHours must be above 0"),
  coverPct: z.number().int().positive().optional(),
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
