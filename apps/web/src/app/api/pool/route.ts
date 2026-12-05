// Mock of the agents API pool view (apps/agents/src/pools.ts) plus simulated
// deposits. Swap for the agents API once the InsurancePool contract is live.

import { NextResponse } from "next/server";
import type { PoolOverviewResponse, PoolPosition } from "@taintzero/types";
import { MOCK_POOL, type MockPoolStake } from "@/lib/mock/data";
import type { PoolActionInput } from "@/lib/queries/pool";

export const dynamic = "force-dynamic";

const YEAR_MS = 365 * 24 * 3600 * 1000;

/** Premiums are what LPs earn: annualise the last 30 days over current deposits. */
function apyPct(): number {
  if (MOCK_POOL.totalDepositsUsdc <= 0) return 0;
  return round2(
    ((MOCK_POOL.premiums30dUsdc * 12) / MOCK_POOL.totalDepositsUsdc) * 100,
  );
}

function earned(stake: MockPoolStake, now: number): number {
  const accrued =
    (stake.depositedUsdc * apyPct() * (now - stake.since)) / 100 / YEAR_MS;
  return stake.settledEarnedUsdc + accrued;
}

function positionOf(address: string | null): PoolPosition | null {
  const stake = address ? MOCK_POOL.stakes[address.toLowerCase()] : undefined;
  if (!stake) return null;
  return {
    depositedUsdc: round2(stake.depositedUsdc),
    earnedUsdc: round2(earned(stake, Date.now())),
    sharePct: round2((stake.depositedUsdc / MOCK_POOL.totalDepositsUsdc) * 100),
  };
}

function overview(address: string | null): PoolOverviewResponse {
  const { totalDepositsUsdc, reservedUsdc } = MOCK_POOL;
  return {
    totalDepositsUsdc: round2(totalDepositsUsdc),
    reservedUsdc,
    utilizationPct: round2((reservedUsdc / totalDepositsUsdc) * 100),
    apyPct: apyPct(),
    premiums30dUsdc: MOCK_POOL.premiums30dUsdc,
    claimsPaid30dUsdc: MOCK_POOL.claimsPaid30dUsdc,
    riskCaps: MOCK_POOL.riskCaps,
    position: positionOf(address),
  };
}

export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get("address");
  return NextResponse.json(overview(address));
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as PoolActionInput | null;
  const amount = Number(body?.amountUsdc);
  if (!body?.address || !(amount > 0)) {
    return NextResponse.json({ error: "Invalid pool request" }, { status: 400 });
  }

  const key = body.address.toLowerCase();
  const now = Date.now();
  const stake = MOCK_POOL.stakes[key] ?? {
    depositedUsdc: 0,
    settledEarnedUsdc: 0,
    since: now,
  };

  if (body.action === "withdraw") {
    // Reserved cover can't leave: only the unreserved part of the pool is withdrawable.
    const free = MOCK_POOL.totalDepositsUsdc - MOCK_POOL.reservedUsdc;
    if (amount > stake.depositedUsdc || amount > free) {
      return NextResponse.json(
        { error: "Amount exceeds your withdrawable balance" },
        { status: 400 },
      );
    }
  }

  const delta = body.action === "deposit" ? amount : -amount;
  MOCK_POOL.stakes[key] = {
    depositedUsdc: stake.depositedUsdc + delta,
    settledEarnedUsdc: earned(stake, now),
    since: now,
  };
  MOCK_POOL.totalDepositsUsdc += delta;

  return NextResponse.json(overview(body.address));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
