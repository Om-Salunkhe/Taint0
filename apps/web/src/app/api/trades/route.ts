import { NextResponse } from "next/server";
import type {
  ClaimRecord,
  CoverWindowOption,
  PolicyRecord,
  TradeRecord,
  TradeSide,
} from "@taintzero/types";
import {
  MOCK_TRADES,
  MOCK_QUOTES,
  MOCK_PROOFS,
  MOCK_POLICIES,
  MOCK_CLAIMS,
  MOCK_DECISIONS,
  TRADE_BUILDER_CONFIG,
  evaluateFirmUnderwriting,
} from "@/lib/mock/data";

interface CreateTradeBody {
  side?: TradeSide;
  sellerId?: string;
  sellerName?: string;
  buyerId?: string;
  amountInr: number | string;
  rate?: number | string;
  coverWindow?: CoverWindowOption;
  tokenSymbol?: "USDT" | "USDC";
  upiId: string;
}

interface PatchTradeBody {
  tradeId: string;
  action:
    | "submit_passport"
    | "buy_cover"
    | "simulate_upi"
    | "release_escrow"
    | "file_claim"
    | "close_trade";
  passportCode?: string;
  holdId?: string;
}

function buildTradeDetailPayload(trade: TradeRecord) {
  const quotes = MOCK_QUOTES.filter((q) => q.tradeId === trade.id);
  const proof = trade.passportCode
    ? (MOCK_PROOFS[trade.passportCode] ?? MOCK_PROOFS["ZKTLS-HDFC-9941"]!)
    : MOCK_PROOFS["ZKTLS-HDFC-9941"]!;
  const policy = trade.policyId
    ? (MOCK_POLICIES.find((p) => p.id === trade.policyId) ?? null)
    : null;
  const claim = trade.claimId
    ? (MOCK_CLAIMS.find((c) => c.id === trade.claimId) ?? null)
    : null;

  return {
    trade,
    quotes,
    proof,
    muleProof: MOCK_PROOFS["ZKTLS-RENTED-MULE"]!,
    policy,
    claim,
    protocolMeta: TRADE_BUILDER_CONFIG.protocolMeta,
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  const status = searchParams.get("status");

  if (id) {
    const single = MOCK_TRADES.find((t) => t.id === id);
    if (!single) {
      return NextResponse.json({ error: "Trade not found" }, { status: 404 });
    }
    return NextResponse.json(buildTradeDetailPayload(single));
  }

  let trades = [...MOCK_TRADES];
  if (status && status !== "all") {
    trades = trades.filter((t) => t.status === status);
  }

  return NextResponse.json({
    trades,
    policies: MOCK_POLICIES,
    claims: MOCK_CLAIMS,
    total: trades.length,
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as CreateTradeBody;
    const amountInr = Number(body.amountInr ?? 9000);
    const rate = Number(
      body.rate ?? TRADE_BUILDER_CONFIG.rateConfig.defaultRate,
    );
    const tradeId = `TRD-${Math.floor(1000 + Math.random() * 9000)}`;
    const side: TradeSide = body.side === "buy" ? "buy" : "sell";

    const newTrade: TradeRecord = {
      id: tradeId,
      side,
      sellerId: body.sellerId ?? "0.0.482910",
      sellerName: body.sellerName ?? "Rajesh Kumar",
      buyerId: side === "buy" ? (body.buyerId ?? "0.0.491022") : undefined,
      buyer: side === "buy" ? "Ananya Kapoor" : "Awaiting buyer",
      buyerEns: "",
      amountInr,
      amountUsdt: Number((amountInr / rate).toFixed(2)),
      tokenSymbol: body.tokenSymbol ?? "USDT",
      rate,
      coverWindow: body.coverWindow ?? "90d",
      status: "Awaiting Bank Check",
      action: "Verify bank",
      createdAt: Date.now(),
      updated: "Just now",
      upiId: body.upiId.trim(),
      upiReference: `${tradeId}-TAINTZERO`,
    };

    MOCK_TRADES.unshift(newTrade);

    return NextResponse.json({
      success: true,
      ...buildTradeDetailPayload(newTrade),
    });
  } catch {
    return NextResponse.json(
      { error: "Invalid trade payload" },
      { status: 400 },
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json()) as PatchTradeBody;
    const trade = MOCK_TRADES.find((t) => t.id === body.tradeId);

    if (!trade) {
      return NextResponse.json({ error: "Trade not found" }, { status: 404 });
    }

    if (body.action === "submit_passport") {
      const code = body.passportCode?.trim() || "ZKTLS-HDFC-9941";
      const proof = MOCK_PROOFS[code] ?? MOCK_PROOFS["ZKTLS-HDFC-9941"]!;
      trade.buyerId = "0.0.491022";
      evaluateFirmUnderwriting(trade, proof);
    }

    if (body.action === "buy_cover") {
      if (trade.status !== "Quote Ready") {
        return NextResponse.json(
          { error: "Cover cannot be activated in current trade state" },
          { status: 400 },
        );
      }

      const feePct = trade.quoteFeePct ?? 0.44;
      const feeInr =
        trade.quoteFeeInr ?? Math.round(trade.amountInr * (feePct / 100));
      const policyId = `POL-${Math.floor(1000 + Math.random() * 9000)}`;
      const windowMs =
        trade.coverWindow === "10m"
          ? 600000
          : trade.coverWindow === "30d"
            ? 2592000000
            : 7776000000;

      const newPolicy: PolicyRecord = {
        id: policyId,
        policyNftId: `0.0.490120/${policyId.replace("POL-", "")}`,
        tradeId: trade.id,
        coveredAmountInr: trade.amountInr,
        coveredAmountUsdt: trade.amountUsdt,
        premiumPaidInr: feeInr,
        premiumPct: feePct,
        underwriters: ["Actuary Engine"],
        status: "Active",
        coverPeriod: trade.coverWindow,
        expiresAt: Date.now() + windowMs,
        collateral: "Locked",
        txHash: "0x12ea5098ff4178cc",
      };

      MOCK_POLICIES.unshift(newPolicy);
      trade.policyId = policyId;
      trade.status = "Escrow Locked";
      trade.action = "Pay INR via UPI";
      trade.updated = "Just now";
    }

    if (body.action === "simulate_upi") {
      trade.upiPaid = true;
      trade.utrMasked = "••••8901";
      trade.status = "Payment Verified";
      trade.action = "Release escrow";
      trade.updated = "Just now";
    }

    if (body.action === "release_escrow") {
      trade.usdtReleased = true;
      trade.status = "Settled";
      trade.action = "Shield active";
      trade.updated = "Just now";
      if (trade.policyId) {
        const policy = MOCK_POLICIES.find((p) => p.id === trade.policyId);
        if (policy) {
          policy.collateral = "Released";
        }
      }
    }

    if (body.action === "file_claim") {
      const claimId = `CLM-${Math.floor(100 + Math.random() * 900)}`;
      const holdId =
        body.holdId?.trim() ||
        trade.holdId ||
        `HOLD-HDFC-${Math.floor(100000 + Math.random() * 900000)}`;

      const newClaim: ClaimRecord = {
        id: claimId,
        policyId: trade.policyId ?? "POL-8815",
        tradeId: trade.id,
        holdId,
        upiReference: trade.upiReference,
        frozenAmountInr: trade.amountInr,
        payoutInr: trade.amountInr,
        timeToPayoutSeconds: 4.2,
        evidenceHash: "0xfe89a024cb5110aa",
        heldFundsStatus: "Still held",
        nextDeadline: "20 days remaining",
        status: "Paid",
        createdAt: Date.now(),
        txHash: "0xfe89a024cb5110aa",
      };

      MOCK_CLAIMS.unshift(newClaim);
      trade.claimId = claimId;
      trade.holdId = holdId;
      trade.freezeDetected = true;
      trade.status = "Claim Paid";
      trade.action = "View dispute letter";
      trade.updated = "Just now";

      if (trade.policyId) {
        const policy = MOCK_POLICIES.find((p) => p.id === trade.policyId);
        if (policy) {
          policy.status = "Claimed";
        }
      }

      MOCK_DECISIONS.unshift({
        id: `DEC-${Math.floor(9200 + Math.random() * 799)}`,
        time: "Just now",
        timestamp: Date.now(),
        event: "Payout",
        agentEns: "recovery.taintzero.eth",
        agentName: "Recovery Desk",
        posture: "Aggressive",
        tradeId: trade.id,
        amountInr: trade.amountInr,
        amountUsdt: trade.amountUsdt,
        payoutInr: trade.amountInr,
        buyerProfile: "Mule-like",
        reason: `Bank hold ${holdId} verified against UTR ${trade.upiReference}. 4.2s upfront USDC payout executed; 20-day RBI subrogation recovery active.`,
        txHash: "0xfe89a024cb5110aa",
        riskBreakdown: {
          accountAgeYears: 1.5,
          seasoningDays: 14,
          hasSalaryCredits: false,
          outflowVelocity24h: 4,
          score: 50,
        },
        guardrailChecks: [
          {
            name: "Policy Status",
            limit: "Active",
            actual: "Active",
            passed: true,
          },
          {
            name: "UTR Match",
            limit: trade.upiReference,
            actual: "Matched",
            passed: true,
          },
        ],
        toolTrace: [
          `verify_reclaim_hold_attestation(${holdId})`,
          `execute_usdc_payout(amount: ${trade.amountUsdt} USDC)`,
          "draft_rbi_contestation_letter()",
        ],
        hcsSequenceNumber: 489210 + MOCK_DECISIONS.length,
        hcsTopicId: "0.0.490120",
      });
    }

    if (body.action === "close_trade") {
      trade.status = "Cancelled";
      trade.action = "Closed";
      trade.updated = "Just now";
    }

    return NextResponse.json({
      success: true,
      ...buildTradeDetailPayload(trade),
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to update trade" },
      { status: 400 },
    );
  }
}
