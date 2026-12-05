import { NextResponse } from "next/server";
import { z } from "zod";
import type { TradeDetail } from "@taintzero/types";
import { toTradeDetail, type RawTradeDetail } from "@/lib/adapters/trades";
import { agentsErrorResponse, agentsFetch } from "@/server/agents";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const tradeId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const utr = z.string().regex(/^\d{12}$/, "The UTR is the 12-digit UPI reference");

async function detail(id: string): Promise<TradeDetail> {
  return toTradeDetail(await agentsFetch<RawTradeDetail>(`/trades/${id}`));
}

export async function GET(_request: Request, { params }: Params) {
  const id = tradeId.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Not a trade ID." }, { status: 400 });
  try {
    return NextResponse.json(await detail(id.data));
  } catch (err) {
    return agentsErrorResponse(err);
  }
}

// Each action is one agents API call (apps/agents/README.md#api). Proof actions answer with the page to sign in on.
const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("set_cover"), coverPct: z.number().int().positive() }),
  z.object({ action: z.literal("approve_cover") }),
  z.object({ action: z.literal("requote") }),
  z.object({ action: z.literal("buyer_payment"), utr: utr.optional() }),
  z.object({ action: z.literal("seller_payment"), utr: utr.optional() }),
  z.object({ action: z.literal("report_hold"), utr }),
  z.object({ action: z.literal("retry_claim") }),
  z.object({ action: z.literal("repay") }),
  z.object({ action: z.literal("recheck_hold") }),
  z.object({ action: z.literal("write_off"), approvedBy: z.string().trim().min(1, "Enter the name of the team member approving the write-off").max(80) }),
]);
type ActionInput = z.infer<typeof Action>;

function route(id: string, a: ActionInput): { path: string; body?: unknown } {
  switch (a.action) {
    case "set_cover":
      return { path: `/trades/${id}/cover`, body: { coverPct: a.coverPct } };
    case "approve_cover":
      return { path: `/trades/${id}/seller-approve` };
    case "requote":
      return { path: `/trades/${id}/requote` };
    case "buyer_payment":
      return { path: `/trades/${id}/buyer-payment`, body: a.utr ? { utr: a.utr } : {} };
    case "seller_payment":
      return { path: `/trades/${id}/seller-payment`, body: a.utr ? { utr: a.utr } : {} };
    case "report_hold":
      return { path: `/trades/${id}/hold`, body: { utr: a.utr } };
    case "retry_claim":
      return { path: `/trades/${id}/claim` };
    case "repay":
      return { path: `/trades/${id}/repay` };
    case "recheck_hold":
      return { path: `/recovery/${id}/recheck` };
    case "write_off":
      return { path: `/recovery/${id}/write-off`, body: { approvedBy: a.approvedBy } };
  }
}

/** Runs one step on the trade and returns the fresh trade, plus the proof page when the step started a proof. */
export async function POST(request: Request, { params }: Params) {
  const id = tradeId.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Not a trade ID." }, { status: 400 });
  const parsed = Action.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Unknown action." }, { status: 400 });
  }
  try {
    const { path, body } = route(id.data, parsed.data);
    const result = await agentsFetch<unknown>(path, { method: "POST", body: body ?? {} });
    const r = (result ?? {}) as { verificationUrl?: string; url?: string; rechecks?: { url: string }[] };
    const verificationUrl = r.verificationUrl ?? r.rechecks?.at(-1)?.url;
    return NextResponse.json({ trade: await detail(id.data), verificationUrl });
  } catch (err) {
    return agentsErrorResponse(err);
  }
}
