import { z } from "zod";
import { agentsFetch } from "@/server/agents";
import { forgetLive } from "@/server/memo";
import { loadTrade, TRADE_ID } from "@/server/trades";
import { Problem, etagFor, idempotent, ok, parseBody, parseId, route } from "@/server/api";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const utr = z.string().regex(/^\d{12}$/, "The UTR is the 12-digit UPI reference");

// Each action is one agents API call (apps/agents/README.md#api). Proof actions answer with the page to sign in on.
const Action = z.discriminatedUnion(
  "action",
  [
    z.object({ action: z.literal("set_cover"), coverPct: z.number().int().positive() }),
    z.object({ action: z.literal("approve_cover") }),
    z.object({ action: z.literal("requote") }),
    z.object({ action: z.literal("buyer_sent") }),
    z.object({ action: z.literal("buyer_payment"), utr: utr.optional() }),
    z.object({ action: z.literal("seller_payment"), utr: utr.optional() }),
    z.object({ action: z.literal("report_hold"), utr }),
    z.object({ action: z.literal("retry_claim") }),
    z.object({ action: z.literal("repay") }),
    z.object({ action: z.literal("recheck_hold") }),
    z.object({
      action: z.literal("write_off"),
      approvedBy: z.string().trim().min(1, "Enter the name of the team member approving the write-off").max(80),
    }),
  ],
  { errorMap: () => ({ message: "action is not one of the trade's actions" }) },
);
type ActionInput = z.infer<typeof Action>;

function agentsCall(id: string, a: ActionInput): { path: string; body?: unknown } {
  const t = `/trades/${encodeURIComponent(id)}`;
  const r = `/recovery/${encodeURIComponent(id)}`;
  switch (a.action) {
    case "set_cover":
      return { path: `${t}/cover`, body: { coverPct: a.coverPct } };
    case "approve_cover":
      return { path: `${t}/seller-approve` };
    case "requote":
      return { path: `${t}/requote` };
    case "buyer_sent":
      return { path: `${t}/buyer-sent` };
    case "buyer_payment":
      return { path: `${t}/buyer-payment`, body: a.utr ? { utr: a.utr } : {} };
    case "seller_payment":
      return { path: `${t}/seller-payment`, body: a.utr ? { utr: a.utr } : {} };
    case "report_hold":
      return { path: `${t}/hold`, body: { utr: a.utr } };
    case "retry_claim":
      return { path: `${t}/claim` };
    case "repay":
      return { path: `${t}/repay` };
    case "recheck_hold":
      return { path: `${r}/recheck` };
    case "write_off":
      return { path: `${r}/write-off`, body: { approvedBy: a.approvedBy } };
  }
}

/**
 * Runs one step on the trade. Returns the fresh trade, plus `verificationUrl` when the step started a proof (the proof
 * is the long-running part: the trade's stage shows its progress).
 *
 * Send If-Match with the trade's ETag to act only on the version you saw (412 if it changed), and an Idempotency-Key
 * so a retried request can't run the step twice.
 */
export const POST = route<Params>(async (request, { params }) => {
  const id = parseId((await params).id, TRADE_ID, "trade");
  const text = await request.text();
  return idempotent(request, text, async () => {
    const input = parseBody(text, Action);

    const ifMatch = request.headers.get("If-Match");
    if (ifMatch && ifMatch !== "*") {
      const current = etagFor(await loadTrade(id));
      if (!ifMatch.split(",").some((t) => t.trim() === current)) {
        throw new Problem(
          412,
          "TRADE_CHANGED",
          "Trade changed",
          "The trade changed since you loaded it. Check its new state and try again.",
        );
      }
    }

    const { path, body } = agentsCall(id, input);
    const result = await agentsFetch<unknown>(path, { method: "POST", body: body ?? {} });
    forgetLive();
    const r = (result ?? {}) as { verificationUrl?: string; rechecks?: { url: string }[] };
    const trade = await loadTrade(id);
    return ok(request, { trade, verificationUrl: r.verificationUrl ?? r.rechecks?.at(-1)?.url }, "no-store", {
      ETag: etagFor(trade),
      "Content-Location": `/api/trades/${encodeURIComponent(id)}`,
    });
  });
});
