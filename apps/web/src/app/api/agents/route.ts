import type { AgentsDashboardResponse } from "@taintzero/types";
import { toAgentsDashboard, type RawAgentsResponse } from "@/lib/adapters/agents";
import { agentsFetch } from "@/server/agents";
import { ok, route } from "@/server/api";
import { KEYS, TTL, memo } from "@/server/memo";

export const dynamic = "force-dynamic";

async function dashboard(): Promise<AgentsDashboardResponse> {
  const raw = await memo(KEYS.agentsDashboard, TTL.live, () => agentsFetch<RawAgentsResponse>("/agents"));
  return toAgentsDashboard(raw);
}

/** The insurers, their live pools, recent quotes, approvals and x402 payments, from the agents API. */
export const GET = route(async (request) => ok(request, await dashboard(), "revalidate"));
