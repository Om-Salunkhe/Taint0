import { NextResponse } from "next/server";
import { z } from "zod";
import type { CreateTradeResponse, TradesListResponse } from "@taintzero/types";
import { toTradeSummaries, type RawTradesList } from "@/lib/adapters/trades";
import { agentsErrorResponse, agentsFetch } from "@/server/agents";

export const dynamic = "force-dynamic";

/** Every trade the buyer's and seller's agents know, newest first. */
export async function GET() {
  try {
    const raw = await agentsFetch<RawTradesList>("/trades");
    return NextResponse.json({ trades: toTradeSummaries(raw) } satisfies TradesListResponse);
  } catch (err) {
    return agentsErrorResponse(err);
  }
}

// The agents API checks the bounds again (apps/agents/src/api.ts, StartTrade); these only stop obvious typos early.
const CreateTrade = z.object({
  amountUsdc: z.number().positive(),
  amountInr: z.number().positive(),
  coverHours: z.number().positive(),
  coverPct: z.number().int().positive().optional(),
  buyerName: z.string().trim().min(1).max(120).optional(),
});

/**
 * Opens a trade: the buyer's agent starts the buyer's bank proof and returns its page. The agents choose the trade ID
 * and may cut the sale so the fees fit the seller's balance (`reduced`).
 */
export async function POST(request: Request) {
  const parsed = CreateTrade.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter the USDC amount, the rupee amount and the cover length." }, { status: 400 });
  }
  try {
    const created = await agentsFetch<CreateTradeResponse>("/trades", { method: "POST", body: parsed.data });
    return NextResponse.json(created);
  } catch (err) {
    return agentsErrorResponse(err);
  }
}
