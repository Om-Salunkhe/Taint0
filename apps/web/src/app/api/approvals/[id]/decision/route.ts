import { z } from "zod";
import { toApproval, type RawApproval } from "@/lib/adapters/agents";
import { AgentsApiError, agentsFetch } from "@/server/agents";
import { forgetLive } from "@/server/memo";
import { Problem, ok, parseBody, parseId, route } from "@/server/api";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const Decision = z.object({
  decision: z.enum(["approve", "reject"], { errorMap: () => ({ message: "decision is approve or reject" }) }),
});

/**
 * A team member decides a trade an insurer held for approval; approving makes that insurer quote the trade again.
 * PUT, because a decision is set once: sending the same decision again is harmless, a different one is a 409
 * (ALREADY_DECIDED, from the agents). Returns the decided approval.
 */
export const PUT = route<Params>(async (request, { params }) => {
  const id = parseId((await params).id, /^[A-Za-z0-9_.:-]{1,128}$/, "approval");
  const { decision } = parseBody(await request.text(), Decision);
  try {
    const approval = await agentsFetch<RawApproval>(`/approvals/${encodeURIComponent(id)}`, {
      method: "POST",
      body: { decision },
    });
    forgetLive();
    return ok(request, toApproval(approval), "no-store");
  } catch (err) {
    // The agents refuse any second decision; for PUT, the same decision again is a success with nothing to change.
    if (!(err instanceof AgentsApiError) || err.code !== "ALREADY_DECIDED") throw err;
    const raw = await agentsFetch<{ approvals: RawApproval[] }>("/agents");
    const current = raw.approvals.find((a) => a.id === id);
    if (current && current.status === (decision === "approve" ? "approved" : "rejected")) {
      return ok(request, toApproval(current), "no-store");
    }
    throw new Problem(409, "ALREADY_DECIDED", "Already decided", "This approval was already decided the other way.");
  }
});
