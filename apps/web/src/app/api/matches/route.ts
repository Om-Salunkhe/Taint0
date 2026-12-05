import { z } from "zod";
import type { BuyerMatch } from "@taintzero/types";
import { agentsFetch } from "@/server/agents";
import { ok, parseQuery, route } from "@/server/api";

export const dynamic = "force-dynamic";

const Query = z.object({
  amountUsdc: z.coerce.number({ invalid_type_error: "amountUsdc is required" }).positive("amountUsdc must be above 0"),
  coverPct: z.coerce.number({ invalid_type_error: "coverPct is required" }).int().positive("coverPct must be above 0"),
  coverHours: z.coerce.number({ invalid_type_error: "coverHours is required" }).positive("coverHours must be above 0"),
});

/**
 * The best listed buyers for a sale, best first, with an indicative fee. The real fee comes from the insurers' signed
 * quotes. Already ranked by the matching agent, so there is no sort or paging.
 */
export const GET = route(async (request) => {
  const q = parseQuery(request, Query);
  const params = new URLSearchParams({
    amountUsdc: String(q.amountUsdc),
    coverPct: String(q.coverPct),
    coverHours: String(q.coverHours),
  });
  return ok(request, await agentsFetch<BuyerMatch[]>(`/matches?${params}`), "revalidate");
});
