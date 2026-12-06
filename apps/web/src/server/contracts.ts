// Read-only contract facts, straight from Hedera. The contracts own money, limits and debt (root AGENTS.md), so the web
// app reads them here instead of through the agents: the pool page and the order form's limits keep working while the
// agents are down. Addresses and ABIs come from packages/contracts/deployments, the files the deploy script writes.
// Route handlers only: no keys, nothing written.

import { memo, TTL } from "./memo";
import { createPublicClient, http, formatUnits, type Abi, type Address } from "viem";
import { hederaTestnet } from "viem/chains";
import deployment from "@taintzero/contracts/deployments/hedera-testnet.json";
import poolAbiJson from "@taintzero/contracts/deployments/abi/InsurancePool.json";
import policyManagerAbiJson from "@taintzero/contracts/deployments/abi/PolicyManager.json";
import buyerLockAbiJson from "@taintzero/contracts/deployments/abi/BuyerLock.json";
import escrowAbiJson from "@taintzero/contracts/deployments/abi/Escrow.json";
import type { InsurerKey, ReadValue, WalletTokenStatus } from "@taintzero/types";
import { env } from "@/env";

const POOL_ABI = poolAbiJson as Abi;
export const POLICY_MANAGER_ABI = policyManagerAbiJson as Abi;
export const BUYER_LOCK_ABI = buyerLockAbiJson as Abi;
export const ESCROW_ABI = escrowAbiJson as Abi;

/** The deployment the web app reads: addresses, the USDC token and the insurers' public identities. */
export const DEPLOYMENT = {
  network: "testnet" as const,
  chainId: deployment.chainId,
  usdc: deployment.usdc,
  policyManager: deployment.contracts.PolicyManager as Address,
  escrow: deployment.contracts.Escrow as Address,
  buyerLock: deployment.contracts.BuyerLock as Address,
  pools: deployment.contracts.pools as Record<InsurerKey, Address>,
  insurers: deployment.roles.insurers as Record<InsurerKey, { address: string; ens: string }>,
};

export const INSURER_KEYS = Object.keys(DEPLOYMENT.pools) as InsurerKey[];

const client = createPublicClient({ chain: hederaTestnet, transport: http(env.HEDERA_JSON_RPC_URL, { timeout: 10_000 }) });

export const usdc = (raw: bigint) => Number(formatUnits(raw, DEPLOYMENT.usdc.decimals));

export const read = <T>(address: Address, abi: Abi, functionName: string, args: readonly unknown[] = []) =>
  client.readContract({ address, abi, functionName, args }) as Promise<T>;

/** Runs a read and keeps its failure as a message, so one unreadable value doesn't hide the rest. */
export async function settle<T>(p: Promise<T>): Promise<ReadValue<T>> {
  try {
    return { value: await p };
  } catch (err) {
    const e = err as { shortMessage?: string; message?: string };
    return { value: null, error: e.shortMessage ?? e.message ?? "read failed" };
  }
}

export interface PoolOnChain {
  balanceUsdc: number;
  /** Cover promised to live policies. */
  reservedUsdc: number;
  maxTotalUsdc: number;
  maxPerTradeUsdc: number;
  stopLinePct: number;
}

/** InsurancePool.getPoolMetrics() and limits() for one insurer. */
async function readPool(key: InsurerKey): Promise<PoolOnChain> {
  const address = DEPLOYMENT.pools[key];
  const [[balance, reserved], [maxTotal, maxPerTrade, stopLinePct]] = await Promise.all([
    read<[bigint, bigint]>(address, POOL_ABI, "getPoolMetrics"),
    read<[bigint, bigint, number]>(address, POOL_ABI, "limits"),
  ]);
  return {
    balanceUsdc: usdc(balance),
    reservedUsdc: usdc(reserved),
    maxTotalUsdc: usdc(maxTotal),
    maxPerTradeUsdc: usdc(maxPerTrade),
    stopLinePct: Number(stopLinePct),
  };
}

/** PolicyManager's cover length range and claim grace, in hours. */
async function readPolicyRules(): Promise<{ minCoverHours: number; maxCoverHours: number; claimGraceHours: number }> {
  const [min, max, grace] = await Promise.all([
    read<bigint>(DEPLOYMENT.policyManager, POLICY_MANAGER_ABI, "minCoverDuration"),
    read<bigint>(DEPLOYMENT.policyManager, POLICY_MANAGER_ABI, "maxCoverDuration"),
    read<bigint>(DEPLOYMENT.policyManager, POLICY_MANAGER_ABI, "claimGrace"),
  ]);
  const hours = (s: bigint) => Number(s) / 3600;
  return { minCoverHours: hours(min), maxCoverHours: hours(max), claimGraceHours: hours(grace) };
}

/** What a seller still owes from paid claims (PolicyManager.debtOf). */
async function readSellerDebt(seller: string): Promise<number> {
  return usdc(await read<bigint>(DEPLOYMENT.policyManager, POLICY_MANAGER_ABI, "debtOf", [seller as Address]));
}

/** USDC the buyer lock has credited to a buyer and not yet paid out (BuyerLock.buyerOwed). */
async function readBuyerOwed(buyer: string): Promise<number> {
  return usdc(await read<bigint>(DEPLOYMENT.buyerLock, BUYER_LOCK_ABI, "buyerOwed", [buyer as Address]));
}

/** An account's USDC balance from the mirror node; 0 when the account isn't associated with the token. */
async function readUsdcBalance(accountId: string): Promise<number> {
  const tokenId = DEPLOYMENT.usdc.tokenId;
  const res = await fetch(`${env.HEDERA_MIRROR_URL}/api/v1/accounts/${accountId}/tokens?token.id=${tokenId}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`mirror node ${res.status}`);
  const body = (await res.json()) as { tokens: { token_id: string; balance: number | string }[] };
  const t = body.tokens.find((x) => x.token_id === tokenId);
  return t ? usdc(BigInt(t.balance)) : 0;
}

/**
 * Whether a wallet can receive the USDC on Hedera: the EVM address must be a Hedera account, associated with the token
 * or with free automatic associations. Escrow's release to a wallet that can't receive it fails.
 */
async function readWalletToken(address: string): Promise<Omit<WalletTokenStatus, "address">> {
  const tokenId = DEPLOYMENT.usdc.tokenId;
  const get = (path: string) =>
    fetch(`${env.HEDERA_MIRROR_URL}/api/v1${path}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  const acct = await get(`/accounts/${address}`);
  if (acct.status === 404) return { exists: false, associated: false, autoAssociations: 0, canReceive: false };
  if (!acct.ok) throw new Error(`mirror node ${acct.status}`);
  const a = (await acct.json()) as { account: string; max_automatic_token_associations?: number };
  const toks = await get(`/accounts/${a.account}/tokens?token.id=${tokenId}`);
  if (!toks.ok) throw new Error(`mirror node ${toks.status}`);
  const associated = ((await toks.json()) as { tokens: { token_id: string }[] }).tokens.some((t) => t.token_id === tokenId);
  const autoAssociations = a.max_automatic_token_associations ?? 0;
  return { exists: true, accountId: a.account, associated, autoAssociations, canReceive: associated || autoAssociations !== 0 };
}

// Shared reads: concurrent requests share one call, and each result is reused briefly (see server/memo.ts).

/** Whether a wallet can receive the trade token (mirror node). */
export const walletToken = (address: string) => memo(`wallet:${address.toLowerCase()}`, TTL.live, () => readWalletToken(address));

/** InsurancePool.getPoolMetrics() and limits() for one insurer. */
export const poolOnChain = (key: InsurerKey) => memo(`pool:${key}`, TTL.live, () => readPool(key));

/** PolicyManager's cover length range and claim grace, in hours. Contract settings, so cached for minutes. */
export const policyRules = () => memo("policy-rules", TTL.rules, readPolicyRules);

/** What a seller still owes from paid claims (PolicyManager.debtOf). */
export const sellerDebtUsdc = (seller: string) => memo(`debt:${seller}`, TTL.live, () => readSellerDebt(seller));

/** USDC the buyer lock has credited to a buyer and not yet paid out (BuyerLock.buyerOwed). */
export const buyerOwedUsdc = (buyer: string) => memo(`owed:${buyer}`, TTL.live, () => readBuyerOwed(buyer));

/** An account's USDC balance from the mirror node; 0 when the account isn't associated with the token. */
export const usdcBalance = (accountId: string) => memo(`usdc:${accountId}`, TTL.live, () => readUsdcBalance(accountId));

export const hashscan = (kind: "account" | "contract" | "transaction" | "topic", id: string) =>
  `https://hashscan.io/${DEPLOYMENT.network}/${kind}/${id}`;
