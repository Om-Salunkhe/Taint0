// Maps the agents API's `GET /agents` response (apps/agents/src/api.ts) into the UI's `AgentsDashboardResponse`.
// Only unit conversion and summing happen here: every value comes from the agents. Raw types mirror the API as
// served (bigints arrive as strings).

import type {
  AgentsDashboardResponse,
  InsurerApproval,
  InsurerKey,
  InsurerQuoteEvent,
  InsurerScorecard,
  InsurerStyle,
  InsurerView,
  RiskGroup,
  X402Payment,
} from "@taintzero/types";

interface RawPool {
  balanceMicro: string;
  reservedMicro: string;
  utilization: number;
  source: "contract" | "account";
  poolId: string;
  balanceUsdc: number;
  promisedUsdc: number;
}

interface RawGroupStats {
  label: string;
  pdStart: number;
  pdNow: number;
  policies: number;
  claims: number;
}

interface RawQuote {
  agent: InsurerKey;
  tradeId: string;
  group: RiskGroup;
  decision: "quote" | "refuse";
  offers: { coverPct: number; feeBps: number; shareBps: number; startRateBps: number; lockBps: number }[];
  tradeMicro?: string;
  tradePaise?: string;
  reason: string;
  traceHash: string;
  createdAt: string;
}

interface RawInsurer {
  key: InsurerKey;
  name: string;
  ens: string;
  style: InsurerStyle;
  account: string;
  accountLink: string;
  settings: InsurerView["settings"];
  pool: RawPool | { error: string };
  paused?: { until: number; reason: string };
  scorecard: {
    groups: Partial<Record<RiskGroup, RawGroupStats>>;
    policies: { active: number; total: number };
    feesEarnedUsdc: number;
    claimsPaidUsdc: number;
    lossRatio: number;
  };
  recentQuotes: RawQuote[];
}

export interface RawApproval {
  id: string;
  agent: string;
  tradeId: string;
  amountInr: number;
  reason: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  decidedAt?: string;
}

export interface RawAgentsResponse {
  model: string;
  insurers: RawInsurer[];
  x402: { payer: string; payee: string; tradeId: string; amountMicro: string; txId?: string; at: string }[];
  approvals: RawApproval[];
  topics: Record<string, { id: string; link: string }>;
  contracts: { ready: boolean };
}

/** `POST /approvals/:id` answers with one approval in this shape too. */
export function toApproval({ agent, ...rest }: RawApproval): InsurerApproval {
  return { ...rest, insurer: agent };
}

const micro = (v: string | undefined) => (v === undefined ? undefined : Number(v) / 1e6);
const round1 = (n: number) => Math.round(n * 10) / 10;

function toScorecard(s: RawInsurer["scorecard"]): InsurerScorecard {
  return {
    activePolicies: s.policies.active,
    totalPolicies: s.policies.total,
    feesEarnedUsdc: s.feesEarnedUsdc,
    claimsPaidUsdc: s.claimsPaidUsdc,
    lossRatio: s.lossRatio,
    groups: s.groups,
  };
}

function toInsurer(r: RawInsurer): InsurerView {
  const poolOk = !("error" in r.pool);
  return {
    key: r.key,
    name: r.name,
    ens: r.ens,
    style: r.style,
    account: r.account,
    accountLink: r.accountLink,
    settings: r.settings,
    pool:
      "error" in r.pool
        ? null
        : {
            balanceUsdc: r.pool.balanceUsdc,
            promisedUsdc: r.pool.promisedUsdc,
            utilizationPct: round1(r.pool.utilization * 100),
            source: r.pool.source,
            poolId: r.pool.poolId,
          },
    ...(poolOk ? {} : { poolError: (r.pool as { error: string }).error }),
    ...(r.paused ? { paused: { until: new Date(r.paused.until).toISOString(), reason: r.paused.reason } } : {}),
    scorecard: toScorecard(r.scorecard),
  };
}

function toQuoteEvent(ins: RawInsurer, q: RawQuote): InsurerQuoteEvent {
  return {
    id: `${q.agent}:${q.tradeId}:${q.createdAt}`,
    insurer: q.agent,
    insurerName: ins.name,
    ens: ins.ens,
    tradeId: q.tradeId,
    group: q.group,
    groupLabel: ins.scorecard.groups[q.group]?.label ?? q.group,
    decision: q.decision,
    offers: q.offers.map(({ coverPct, feeBps, shareBps, lockBps }) => ({ coverPct, feeBps, shareBps, lockBps })),
    tradeUsdc: micro(q.tradeMicro),
    tradeInr: q.tradePaise === undefined ? undefined : Number(q.tradePaise) / 100,
    reason: q.reason,
    traceHash: q.traceHash,
    createdAt: q.createdAt,
  };
}

export function toAgentsDashboard(raw: RawAgentsResponse): AgentsDashboardResponse {
  const insurers = raw.insurers.map(toInsurer);
  const approvals = raw.approvals.map(toApproval);
  const quotes = raw.insurers
    .flatMap((ins) => ins.recentQuotes.map((q) => toQuoteEvent(ins, q)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const x402: X402Payment[] = raw.x402.map((p) => ({
    payer: p.payer,
    payee: p.payee,
    tradeId: p.tradeId,
    amountUsdc: Number(p.amountMicro) / 1e6,
    txId: p.txId,
    at: p.at,
  }));

  const pools = insurers.flatMap((i) => (i.pool ? [i.pool] : []));
  const balanceUsdc = pools.reduce((s, p) => s + p.balanceUsdc, 0);
  const promisedUsdc = pools.reduce((s, p) => s + p.promisedUsdc, 0);
  const sum = (f: (s: InsurerScorecard) => number) => insurers.reduce((s, i) => s + f(i.scorecard), 0);

  return {
    model: raw.model,
    contractsReady: raw.contracts.ready,
    insurers,
    quotes,
    approvals,
    x402,
    topics: Object.entries(raw.topics).map(([name, t]) => ({ name, id: t.id, link: t.link })),
    totals: {
      balanceUsdc,
      promisedUsdc,
      utilizationPct: balanceUsdc > 0 ? round1((promisedUsdc / balanceUsdc) * 100) : 0,
      pendingApprovals: approvals.filter((a) => a.status === "pending").length,
      x402SpentUsdc: x402.reduce((s, p) => s + p.amountUsdc, 0),
      activePolicies: sum((s) => s.activePolicies),
      totalPolicies: sum((s) => s.totalPolicies),
      feesEarnedUsdc: sum((s) => s.feesEarnedUsdc),
      claimsPaidUsdc: sum((s) => s.claimsPaidUsdc),
      activeInsurers: insurers.filter((i) => !i.paused).length,
    },
  };
}
