// The four Hedera topics' messages (version 1). JSON, under 1 KB each, hashes and numbers only: no names, account
// numbers, UPI IDs, balances, or the persistent buyer ID (that stays in the evidence service and the contracts).
// A UI can import these types with: import type { QuoteMsg } from '@taintzero/agents/types';

import { z } from 'zod';

export const MAX_MESSAGE_BYTES = 1024;

const accountId = z.string().regex(/^0\.0\.\d+$/);
const hash32 = z.string().regex(/^0x[0-9a-f]{64}$/);
const tradeId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const intString = z.string().regex(/^\d+$/);

/** Signed numbers, copied from the evidence service's statements so the board can show them. */
const Signals = z.object({
  salary: z.boolean(),
  ageVerified: z.boolean(),
  /** Absent when the evidence service did not sign risk numbers (rows didn't cover 14 days). */
  risk: z
    .object({
      balanceMultiple: z.number().int().min(0).max(10),
      burstSharePct: z.number().int().min(0).max(100),
      quietDays: z.number().int().min(0).max(14),
    })
    .optional(),
});
export type Signals = z.infer<typeof Signals>;

/** Buyer's agent → `requests`: a trade wants cover. */
export const RequestMsg = z.object({
  v: z.literal(1),
  kind: z.literal('request'),
  tradeId,
  /** The seller's agent account that will choose quotes. */
  seller: accountId,
  amountPaise: intString,
  amountMicroUsdc: intString,
  coverSeconds: z.number().int().positive(),
  /** EIP-712 hash of the buyer's `pass_sbi` attestation; insurers fetch and check the statement themselves. */
  passHash: hash32,
  /** EIP-712 hash of the `RiskFeatures` statement, when signed. */
  riskHash: hash32.optional(),
  signals: Signals,
  at: z.number().int(),
});
export type RequestMsg = z.infer<typeof RequestMsg>;

/** One cover level an insurer offers: cover as % of the trade, fee in bps of the trade, largest share of that cover. */
export const Offer = z.object({
  coverPct: z.number().int().positive().max(500),
  feeBps: z.number().int().min(1),
  shareBps: z.number().int().min(1).max(10000),
  /** The formula's starting rate for this level, so anyone can see how far the model moved it. */
  startRateBps: z.number().int().min(0),
  /** Part of the trade USDC kept back from the buyer at release, in basis points. */
  lockBps: z.number().int().min(0).max(10000),
});
export type Offer = z.infer<typeof Offer>;

/** Insurer → `quotes`: a signed menu of cover levels, or a refusal, with a reason of at most 80 characters. */
export const QuoteMsg = z.object({
  v: z.literal(1),
  kind: z.literal('quote'),
  tradeId,
  insurer: accountId,
  ens: z.string().max(64),
  decision: z.enum(['quote', 'refuse']),
  /** Risk group the formula used (A–D). */
  group: z.enum(['A', 'B', 'C', 'D']),
  /** Up to three cover levels; empty on a refusal. */
  offers: z.array(Offer).max(3),
  /** The trade amount the offers are priced on. */
  tradeMicroUsdc: intString.optional(),
  expiresAt: z.number().int().optional(),
  reason: z.string().max(80),
  /** keccak256 of the agent's step list for this trade (served in full by the agents API). */
  traceHash: hash32,
  /** EIP-712 `Quote` signature over the whole menu, by the insurer's key; absent on refusals. */
  signature: z.string().regex(/^0x[0-9a-f]{130}$/).optional(),
});
export type QuoteMsg = z.infer<typeof QuoteMsg>;

/** Seller's agent → `decisions`: the cover level and quotes it took, or why it declined. */
export const DecisionMsg = z.object({
  v: z.literal(1),
  kind: z.literal('decision'),
  tradeId,
  seller: accountId,
  outcome: z.enum(['insured', 'declined']),
  /** Cover as % of the trade amount; set when insured. */
  coverPct: z.number().int().positive().max(500).optional(),
  /** Each insurer's fee (bps of the trade) and the share of the cover it takes. */
  chosen: z.array(z.object({ insurer: accountId, feeBps: z.number().int().min(0), shareBps: z.number().int().min(1).max(10000) })).max(3),
  /** Policy end, unix seconds: decision consensus time + cover length. */
  endsAt: z.number().int().optional(),
  /** Payment deadline, unix seconds: the deadline the seller passes to Escrow.lock (before any markPaymentStarted). */
  payBy: z.number().int().optional(),
  reason: z.string().max(120),
  at: z.number().int(),
});
export type DecisionMsg = z.infer<typeof DecisionMsg>;

/** Buyer, seller or recovery agent → `evidence`: a proof's hash, never its contents. */
export const EvidenceMsg = z.object({
  v: z.literal(1),
  kind: z.literal('evidence'),
  tradeId,
  evidence: z.enum(['pass', 'payment', 'hold', 'recovery']),
  /** EIP-712 hash of the attestation (pass, payment, hold) or keccak256 of the recovery evidence pack. */
  attestationHash: hash32,
  /** Hold only: the hold date, unix seconds, so insurers can match it to the policy period. */
  holdDate: z.number().int().optional(),
  /**
   * Hold only: the hash of the PolicyManager.claim transaction that paid out. A hold is posted only after its claim is
   * paid, and insurers and the recovery agent check this transaction on-chain before they act on it.
   */
  claimTx: hash32.optional(),
  /**
   * keccak256 of the Reclaim claim identifiers the attestation was made from (sorted, comma-joined), so anyone can tie
   * this record to the Reclaim proof behind it. The identifiers are served by the evidence API. Older readers ignore it.
   */
  reclaimProofHash: hash32.optional(),
  at: z.number().int(),
});
export type EvidenceMsg = z.infer<typeof EvidenceMsg>;

export const SCHEMAS = { requests: RequestMsg, quotes: QuoteMsg, decisions: DecisionMsg, evidence: EvidenceMsg } as const;
export type TopicMessage = RequestMsg | QuoteMsg | DecisionMsg | EvidenceMsg;

/** Serializes a message, refusing anything over 1 KB. */
export function encode(msg: TopicMessage): string {
  const json = JSON.stringify(msg);
  const size = Buffer.byteLength(json, 'utf8');
  if (size > MAX_MESSAGE_BYTES) throw new Error(`${msg.kind} message is ${size} bytes; the limit is ${MAX_MESSAGE_BYTES}`);
  return json;
}

/** Cuts a reason to at most `max` characters, at a word boundary where it can. */
export function shortReason(reason: string, max = 80): string {
  const s = reason.replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1).lastIndexOf(' ');
  return (cut > max * 0.6 ? s.slice(0, cut) : s.slice(0, max)).replace(/[,;:\s-]+$/, '');
}
