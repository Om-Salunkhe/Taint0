import { z } from "zod";
import { agentsFetch } from "@/server/agents";
import { TRADE_ID } from "@/server/trades";
import { ok, parseBody, parseId, route } from "@/server/api";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const Signed = z.object({
  signedAt: z.string().max(40),
  signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/, "signature must be a 65-byte hex signature"),
});

/**
 * The dispute letter, for the seller's wallet only. The browser signs `letterMessage(tradeId, signedAt)`
 * (src/lib/letter.ts) with the connected wallet; the agents check it is the trade's seller and recent. Never cached.
 */
export const POST = route<Params>(async (request, { params }) => {
  const id = parseId((await params).id, TRADE_ID, "trade");
  const input = parseBody(await request.text(), Signed);
  const letter = await agentsFetch<{ tradeId: string; letter: string; replyDeadline: string }>(
    `/recovery/${encodeURIComponent(id)}/letter`,
    { method: "POST", body: input },
  );
  return ok(request, letter, "no-store");
});
