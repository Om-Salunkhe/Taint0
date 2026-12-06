import { z } from "zod";
import type { CreateTradeResponse, InsurerKey } from "@taintzero/types";
import { INSURER_KEYS } from "@/server/contracts";
import { agentsFetch } from "@/server/agents";
import { forgetLive } from "@/server/memo";
import { created, idempotent, parseBody, parseId, route } from "@/server/api";
import { UPI_ID } from "@/lib/schemas/trade";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const Sale = z.object({
  amountUsdc: z.number({ required_error: "amountUsdc is required" }).positive("amountUsdc must be above 0"),
  coverHours: z.number({ required_error: "coverHours is required" }).positive("coverHours must be above 0"),
  coverPct: z.number().int().positive().optional(),
  leadInsurer: z.enum(INSURER_KEYS as [InsurerKey, ...InsurerKey[]]).optional(),
  /** Where the buyer pays: the trade's payment QR code is drawn from it (as for POST /api/trades). */
  sellerUpiId: z
    .string({ required_error: "sellerUpiId is required" })
    .trim()
    .max(100)
    .regex(UPI_ID, "sellerUpiId must be a UPI ID like name@bank"),
  sellerUpiName: z.string().trim().min(1).max(60).optional(),
});

/**
 * The seller picks a listed buyer: the trade starts in that buyer's own wallet at the buyer's price. If the buyer's
 * registration proof is under 30 minutes old and for this amount, it serves the trade (no `verificationUrl`);
 * otherwise the buyer signs in to the bank again. Send an Idempotency-Key so a retry can't start two trades.
 */
export const POST = route<Params>(async (request, { params }) => {
  const id = parseId((await params).id, /^[A-Za-z0-9_-]{1,64}$/, "listing");
  const text = await request.text();
  return idempotent(request, text, async () => {
    const input = parseBody(text, Sale);
    const trade = await agentsFetch<Omit<CreateTradeResponse, "verificationUrl"> & { verificationUrl?: string }>(
      `/matches/${encodeURIComponent(id)}/trade`,
      { method: "POST", body: input },
    );
    forgetLive();
    return created(trade, `/api/trades/${encodeURIComponent(trade.tradeId)}`);
  });
});
