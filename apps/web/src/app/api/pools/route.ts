import { ok, route } from "@/server/api";
import { loadPoolOverview } from "@/server/pools";

export const dynamic = "force-dynamic";

/** The three insurer pools: balances and caps from the contracts, fees and claims from the agents (null without them). */
export const GET = route(async (request) => ok(request, await loadPoolOverview(), "revalidate"));
