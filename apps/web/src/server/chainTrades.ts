// Trades as the contracts hold them. PolicyManager, Escrow and BuyerLock own the money (root AGENTS.md), so the trade
// pages read the policy, the escrow and the buyer lock here, beside the agents' workflow, and keep showing them when
// the agents are down. Events come from the mirror node: it only filters by topic inside a time range, so each
// contract's log is kept in memory and topped up with what is new on every refresh. Route handlers only.

import { decodeEventLog, keccak256, toBytes, type Abi, type Address } from "viem";
import type {
  ChainBuyerLock,
  ChainEscrow,
  ChainEscrowStatus,
  ChainEvent,
  ChainPolicy,
  ChainPolicyStatus,
  ChainTrade,
  InsurerKey,
} from "@taintzero/types";
import { env } from "@/env";
import { BUYER_LOCK_ABI, DEPLOYMENT, ESCROW_ABI, INSURER_KEYS, POLICY_MANAGER_ABI, hashscan, read, settle, usdc } from "./contracts";
import { memo, TTL } from "./memo";

/** The key every contract uses for a trade. */
export const tradeKey = (tradeId: string) => keccak256(toBytes(tradeId));

const POLICY_STATUS: (ChainPolicyStatus | null)[] = [null, "created", "locked", "active", "claimed", "closed", "cancelled"];
const ESCROW_STATUS: (ChainEscrowStatus | null)[] = [null, "locked", "released", "refunded", "expired"];
const REVIEW: ChainBuyerLock["review"][] = ["none", "pending", "returned", "forfeited"];

const nameOf = (k: InsurerKey) => k[0]!.toUpperCase() + k.slice(1);
const insurerOfPool = (pool: string) =>
  INSURER_KEYS.find((k) => DEPLOYMENT.pools[k].toLowerCase() === pool.toLowerCase()) ?? null;

// ---------------------------------------------------------------- reads by trade ID

interface RawPolicy {
  tradeMicroUsdc: bigint;
  tradePaise: bigint;
  coverPct: number;
  status: number;
  writtenOff: boolean;
  coverDuration: bigint;
  createdAt: bigint;
  lockDeadline: bigint;
  startedAt: bigint;
  endsAt: bigint;
  cover: bigint;
  totalFee: bigint;
  claimPaid: bigint;
}
interface RawShare {
  pool: string;
  shareBps: number;
  cover: bigint;
  fee: bigint;
  margin: bigint;
  paid: bigint;
}
interface RawEscrow {
  amount: bigint;
  deadline: bigint;
  paymentStarted: boolean;
  status: number;
}
interface RawLock {
  state: number;
  locked: bigint;
  held: bigint;
  buyer: string;
}

async function readPolicy(tradeId: string): Promise<ChainPolicy | null> {
  const [p, shares] = await Promise.all([
    read<RawPolicy>(DEPLOYMENT.policyManager, POLICY_MANAGER_ABI, "getPolicy", [tradeId]),
    read<RawShare[]>(DEPLOYMENT.policyManager, POLICY_MANAGER_ABI, "getShares", [tradeId]),
  ]);
  const status = POLICY_STATUS[Number(p.status)];
  if (!status) return null;
  return {
    status,
    amountUsdc: usdc(p.tradeMicroUsdc),
    amountInr: Number(p.tradePaise) / 100,
    coverPct: Number(p.coverPct),
    coverUsdc: usdc(p.cover),
    feeUsdc: usdc(p.totalFee),
    coverHours: Number(p.coverDuration) / 3600,
    createdAt: new Date(Number(p.createdAt) * 1000).toISOString(),
    lockDeadline: Number(p.lockDeadline),
    startedAt: Number(p.startedAt),
    endsAt: Number(p.endsAt),
    claimPaidUsdc: usdc(p.claimPaid),
    writtenOff: p.writtenOff,
    shares: shares.map((s) => {
      const key = insurerOfPool(s.pool);
      return {
        insurer: key,
        insurerName: key ? nameOf(key) : s.pool,
        pool: s.pool,
        shareBps: Number(s.shareBps),
        coverUsdc: usdc(s.cover),
        feeUsdc: usdc(s.fee + s.margin),
        paidUsdc: usdc(s.paid),
      };
    }),
  };
}

async function readEscrow(tradeId: string): Promise<ChainEscrow | null> {
  const t = await read<RawEscrow>(DEPLOYMENT.escrow, ESCROW_ABI, "getTrade", [tradeId]);
  const status = ESCROW_STATUS[Number(t.status)];
  if (!status) return null;
  return { status, amountUsdc: usdc(t.amount), deadline: Number(t.deadline), paymentStarted: t.paymentStarted };
}

async function readBuyerLock(tradeId: string): Promise<ChainBuyerLock | null> {
  const l = await read<RawLock>(DEPLOYMENT.buyerLock, BUYER_LOCK_ABI, "getLock", [tradeKey(tradeId)]);
  if (/^0x0{40}$/i.test(l.buyer)) return null;
  return { lockedUsdc: usdc(l.locked), heldUsdc: usdc(l.held), review: REVIEW[Number(l.state)] ?? "none" };
}

/** A trade's policy: shared by the trade page and the list's offline rows. */
export const chainPolicy = (tradeId: string) => memo(`policy:${tradeId}`, TTL.live, () => readPolicy(tradeId));

// ---------------------------------------------------------------- events (mirror node)

interface Log {
  key: string;
  name: string;
  tradeId?: string;
  /** Escrow.Locked: the trade's USDC, in base units. */
  amount?: bigint;
  hash: string;
  at: string;
}

interface MirrorLog {
  data: `0x${string}`;
  topics: `0x${string}`[];
  timestamp: string;
  transaction_hash: string;
}

/** Each contract's decoded log so far, and the consensus time of the last entry. */
const logStore = globalThis as typeof globalThis & { __taintzeroTradeLogsV1?: Map<string, { logs: Log[]; last: string }> };
const logs = (logStore.__taintzeroTradeLogsV1 ??= new Map());

const MAX_PAGES = 20;

async function topUp(address: Address, abi: Abi): Promise<Log[]> {
  const entry = logs.get(address) ?? { logs: [], last: "0" };
  let url: string | null =
    `${env.HEDERA_MIRROR_URL}/api/v1/contracts/${address}/results/logs?order=asc&limit=100&timestamp=gt:${entry.last}`;
  const fresh: Log[] = [];
  let last = entry.last;
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`mirror node ${res.status}`);
    const body = (await res.json()) as { logs: MirrorLog[]; links?: { next?: string | null } };
    for (const l of body.logs) {
      last = l.timestamp;
      try {
        const d = decodeEventLog({ abi, data: l.data, topics: l.topics as [`0x${string}`, ...`0x${string}`[]] });
        const args = d.args as { key?: string; tradeId?: string; amount?: bigint } | undefined;
        if (!args?.key) continue;
        fresh.push({
          key: args.key.toLowerCase(),
          name: d.eventName ?? "",
          tradeId: args.tradeId,
          amount: d.eventName === "Locked" ? args.amount : undefined,
          hash: l.transaction_hash,
          at: new Date(Number(l.timestamp) * 1000).toISOString(),
        });
      } catch {
        // An event this ABI doesn't describe (e.g. from a library): not a trade's.
      }
    }
    url = body.links?.next ? `${env.HEDERA_MIRROR_URL}${body.links.next}` : null;
  }
  const next = { logs: [...entry.logs, ...fresh], last };
  logs.set(address, next);
  return next.logs;
}

/** Every trade event of PolicyManager and Escrow, oldest first, refreshed at most every few seconds. */
export const tradeLogs = () =>
  memo("trade-logs", TTL.live, async () => {
    const [policy, escrow] = await Promise.all([
      topUp(DEPLOYMENT.policyManager, POLICY_MANAGER_ABI),
      topUp(DEPLOYMENT.escrow, ESCROW_ABI),
    ]);
    return { policy, escrow };
  });

const EVENT_KIND: Record<string, ChainEvent["kind"]> = {
  PolicyCreated: "policy_created",
  Locked: "escrow_locked",
  Released: "released",
  Claimed: "claimed",
  PolicyCancelled: "cancelled",
  RefundedOnMismatch: "refunded",
  Expired: "expired",
  PolicyClosed: "closed",
};

/** A trade's contract events, one per transaction. */
function eventsOf(key: string, all: { policy: Log[]; escrow: Log[] }): ChainEvent[] {
  const seen = new Set<string>();
  return [...all.policy, ...all.escrow]
    .filter((l) => l.key === key && EVENT_KIND[l.name])
    .sort((a, b) => a.at.localeCompare(b.at))
    .flatMap((l) => {
      // Escrow.release and PolicyManager.activate run in one transaction: show it once.
      if (seen.has(l.hash)) return [];
      seen.add(l.hash);
      return [{ kind: EVENT_KIND[l.name]!, hash: l.hash, link: hashscan("transaction", l.hash), at: l.at }];
    });
}

export interface PolicyStatus {
  tradeId?: string;
  status: ChainPolicyStatus;
  /** When the policy was created. */
  at: string;
  /** The USDC Escrow locked for the trade, once locked. */
  amountUsdc?: number;
}

/** Where each trade's policy and USDC are, from the contracts' events alone: one mirror-node read covers every trade. */
export async function policyStatuses(): Promise<Map<string, PolicyStatus>> {
  const { policy, escrow } = await tradeLogs();
  const STATUS: Record<string, ChainPolicyStatus> = {
    PolicyCreated: "created",
    PolicyLocked: "locked",
    PolicyActivated: "active",
    Claimed: "claimed",
    PolicyClosed: "closed",
    PolicyCancelled: "cancelled",
  };
  const out = new Map<string, PolicyStatus>();
  for (const l of policy) {
    const status = STATUS[l.name];
    if (!status) continue;
    const prev = out.get(l.key);
    out.set(l.key, { tradeId: prev?.tradeId ?? l.tradeId, status, at: prev?.at ?? l.at });
  }
  for (const l of escrow) {
    const entry = out.get(l.key);
    if (entry && l.amount !== undefined) entry.amountUsdc = usdc(l.amount);
  }
  return out;
}

// ---------------------------------------------------------------- one trade

/**
 * Everything the contracts hold about one trade. Each part is read on its own; the policy must be readable, the rest
 * may be missing (null) without hiding it. Throws when the chain can't be read at all.
 */
export async function chainTrade(tradeId: string): Promise<ChainTrade> {
  const [policy, escrow, buyerLock, events] = await Promise.all([
    chainPolicy(tradeId),
    settle(memo(`escrow:${tradeId}`, TTL.live, () => readEscrow(tradeId))),
    settle(memo(`lock:${tradeId}`, TTL.live, () => readBuyerLock(tradeId))),
    settle(tradeLogs()),
  ]);
  return {
    policy,
    escrow: escrow.value,
    buyerLock: buyerLock.value,
    events: events.value ? eventsOf(tradeKey(tradeId), events.value) : null,
  };
}

/** The policy and escrow only: enough for a list row. */
export async function chainTradeSummary(tradeId: string): Promise<ChainTrade> {
  const [policy, escrow] = await Promise.all([
    chainPolicy(tradeId),
    settle(memo(`escrow:${tradeId}`, TTL.live, () => readEscrow(tradeId))),
  ]);
  return { policy, escrow: escrow.value, buyerLock: null, events: null };
}
