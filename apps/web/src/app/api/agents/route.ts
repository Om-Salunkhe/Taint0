import { NextResponse } from "next/server";
import { z } from "zod";
import type { AgentsDashboardResponse } from "@taintzero/types";
import { toAgentsDashboard, toApproval, type RawAgentsResponse, type RawApproval } from "@/lib/adapters/agents";
import { agentsErrorResponse, agentsFetch } from "@/server/agents";

export const dynamic = "force-dynamic";

async function dashboard(): Promise<AgentsDashboardResponse> {
  return toAgentsDashboard(await agentsFetch<RawAgentsResponse>("/agents"));
}

/** The insurers, their live pools, recent quotes, approvals and x402 payments, from the agents API. */
export async function GET() {
  try {
    return NextResponse.json(await dashboard());
  } catch (err) {
    return agentsErrorResponse(err);
  }
}

const Decide = z.object({
  approvalId: z.string().min(1).max(128),
  decision: z.enum(["approve", "reject"]),
});

/**
 * A team member decides a trade held for approval. Approving makes that insurer quote the trade again. Returns the
 * decided approval and a fresh dashboard.
 */
export async function POST(request: Request) {
  const parsed = Decide.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) {
    return NextResponse.json({ error: "Expected { approvalId, decision: approve | reject }" }, { status: 400 });
  }
  try {
    const { approvalId, decision } = parsed.data;
    const approval = await agentsFetch<RawApproval>(`/approvals/${encodeURIComponent(approvalId)}`, {
      method: "POST",
      body: { decision },
    });
    return NextResponse.json({ approval: toApproval(approval), dashboard: await dashboard() });
  } catch (err) {
    return agentsErrorResponse(err);
  }
}
