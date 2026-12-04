import { NextResponse } from "next/server";
import type { AgentsDashboardResponse } from "@taintzero/types";
import {
  MOCK_AGENT_CAPABILITIES,
  MOCK_APPROVAL_REQUESTS,
  MOCK_DECISIONS,
  MOCK_GUARDRAILS_BY_POOL,
  MOCK_MARKET_STATS,
  MOCK_TRADES,
  MOCK_UNDERWRITERS,
  MOCK_X402_CHECKS,
} from "@/lib/mock/data";

export const dynamic = "force-dynamic";

interface PatchAgentBody {
  action: "save_guardrails" | "toggle_pause" | "approve_trade" | "reject_trade";
  poolEns?: string;
  exposureCapPct?: number;
  perTradeLimitInr?: number;
  feeFloorPct?: number;
  approvalId?: string;
}

function buildAgentsPayload(): AgentsDashboardResponse {
  const x402TotalEarnedInr = MOCK_X402_CHECKS.reduce(
    (sum, item) => sum + item.feeInr,
    0,
  );
  const pendingReviews = MOCK_APPROVAL_REQUESTS.filter(
    (a) => a.status === "pending",
  ).length;
  const sharedPoolInr = MOCK_UNDERWRITERS[0]?.poolBalanceInr ?? 1550000;
  const atRiskInr = MOCK_UNDERWRITERS[0]?.atRiskInr ?? 310000;
  const utilizationPct = Math.round((atRiskInr / sharedPoolInr) * 100);
  const x402Spend24hUsd = Number(
    (0.11 + MOCK_X402_CHECKS.length * 0.01).toFixed(2),
  );

  return {
    pools: MOCK_UNDERWRITERS,
    decisions: MOCK_DECISIONS,
    guardrailsByPool: MOCK_GUARDRAILS_BY_POOL,
    capabilitiesByPool: MOCK_AGENT_CAPABILITIES,
    approvals: MOCK_APPROVAL_REQUESTS,
    poolHealth: {
      sharedPoolInr,
      utilizationPct,
      maxUtilizationPct: 80,
      pendingReviews,
      x402Spend24hUsd,
    },
    x402Checks: MOCK_X402_CHECKS,
    x402TotalEarnedInr,
    hcsStatusLabel: "HCS Consensus Synced",
    stats: MOCK_MARKET_STATS,
  };
}

export async function GET() {
  return NextResponse.json(buildAgentsPayload());
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json()) as PatchAgentBody;

    if (body.action === "save_guardrails" && body.poolEns) {
      const existing = MOCK_GUARDRAILS_BY_POOL[body.poolEns] ?? {
        exposureCapPct: 80,
        perTradeLimitInr: 200000,
        feeFloorPct: 0.25,
        paused: false,
      };
      MOCK_GUARDRAILS_BY_POOL[body.poolEns] = {
        ...existing,
        exposureCapPct: body.exposureCapPct ?? existing.exposureCapPct,
        perTradeLimitInr: body.perTradeLimitInr ?? existing.perTradeLimitInr,
        feeFloorPct: body.feeFloorPct ?? existing.feeFloorPct,
      };
    }

    if (body.action === "toggle_pause" && body.poolEns) {
      const existing = MOCK_GUARDRAILS_BY_POOL[body.poolEns] ?? {
        exposureCapPct: 80,
        perTradeLimitInr: 200000,
        feeFloorPct: 0.25,
        paused: false,
      };
      MOCK_GUARDRAILS_BY_POOL[body.poolEns] = {
        ...existing,
        paused: !existing.paused,
      };
    }

    if (
      (body.action === "approve_trade" || body.action === "reject_trade") &&
      body.approvalId
    ) {
      const item = MOCK_APPROVAL_REQUESTS.find((a) => a.id === body.approvalId);
      if (item) {
        const isApproved = body.action === "approve_trade";
        item.status = isApproved ? "approved" : "rejected";

        if (item.kind === "oversized_trade") {
          const trade = MOCK_TRADES.find((t) => t.id === item.tradeId);
          if (trade) {
            if (isApproved) {
              trade.outcome = "approved";
              trade.status = "Quote Ready";
              trade.action = "Lock escrow";
              trade.quoteFeePct = item.proposedPct;
              trade.quoteFeeInr = item.proposedFeeInr;
              trade.quoteSummary = "Approved by human risk co-sign";
            } else {
              trade.outcome = "blocked";
              trade.status = "Blocked";
              trade.action = "Close trade";
              trade.blockReason =
                "Oversized cover request declined during human underwriter review.";
            }
            trade.updated = "Just now";
          }
        }

        MOCK_DECISIONS.unshift({
          id: `DEC-${Math.floor(9200 + Math.random() * 799)}`,
          time: "Just now",
          timestamp: Date.now(),
          event: isApproved ? "Quote" : "Decline",
          agentEns:
            item.kind === "writeoff"
              ? "recovery.taintzero.eth"
              : "treasury.taintzero.eth",
          agentName:
            item.kind === "writeoff" ? "Recovery Desk" : "Treasury Gate",
          posture: "Cautious",
          tradeId: item.tradeId,
          amountInr: item.amountInr,
          amountUsdt: Number((item.amountInr / 90).toFixed(2)),
          buyerProfile: "Thin history",
          feePct:
            item.kind === "oversized_trade" ? item.proposedPct : undefined,
          feeInr:
            item.kind === "oversized_trade" ? item.proposedFeeInr : undefined,
          reason:
            item.kind === "writeoff"
              ? `2-of-2 guardian co-sign ${isApproved ? "completed" : "rejected"} for unrecovered lien write-off on ${item.tradeId}.`
              : `Review-Before-Settle human co-sign ${isApproved ? "approved" : "rejected"} oversized trade ${item.tradeId} (₹${item.amountInr.toLocaleString("en-IN")}).`,
          txHash: "0x89ab10c4f829a21b",
          riskBreakdown: {
            accountAgeYears: 1.5,
            seasoningDays: 14,
            hasSalaryCredits: false,
            outflowVelocity24h: 2,
            score: 68,
          },
          guardrailChecks: [
            {
              name: "Human Co-Sign",
              limit: "2-of-2 Quorum",
              actual: isApproved ? "Approved" : "Rejected",
              passed: isApproved,
            },
          ],
          toolTrace: [
            `review_before_settle(${item.id})`,
            `human_cosign_decision(${item.status})`,
          ],
          hcsSequenceNumber: 489210 + MOCK_DECISIONS.length,
          hcsTopicId: "0.0.490120",
        });
      }
    }

    return NextResponse.json({
      success: true,
      txHash: "0x89ab10c4f829a21b",
      dashboard: buildAgentsPayload(),
    });
  } catch {
    return NextResponse.json(
      { error: "Invalid agent action" },
      { status: 400 },
    );
  }
}
