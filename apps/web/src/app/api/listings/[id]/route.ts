import type { BuyerListing } from "@taintzero/types";
import { agentsFetch } from "@/server/agents";
import { ok, parseId, route } from "@/server/api";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** One buyer listing: poll it while `status` is `proving` (the buyer's bank check is running). */
export const GET = route<Params>(async (request, { params }) => {
  const id = parseId((await params).id, /^[A-Za-z0-9_-]{1,80}$/, "listing");
  return ok(request, await agentsFetch<BuyerListing>(`/listings/${encodeURIComponent(id)}`), "revalidate");
});
