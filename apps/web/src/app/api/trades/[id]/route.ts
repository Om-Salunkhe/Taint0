import { loadTrade, TRADE_ID } from "@/server/trades";
import { ok, parseId, route } from "@/server/api";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * One trade, with its quotes, steps and the actions each side can take. The ETag is the trade's version: send it as
 * If-Match on POST /api/trades/{id}/actions to act only on the trade you saw.
 */
export const GET = route<Params>(async (request, { params }) => {
  const id = parseId((await params).id, TRADE_ID, "trade");
  return ok(request, await loadTrade(id), "revalidate");
});
