// All settings: `.env` (accounts, topics, endpoints, models) and `config/agents.json` (pricing and personas), both
// validated here. Nothing else in the code holds IDs, keys, prices or limits.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const INSURERS = ['sentinel', 'vanguard', 'alpha'] as const;
export type InsurerKey = (typeof INSURERS)[number];
export const ROLES = ['buyer', 'seller', ...INSURERS, 'recovery'] as const;
export type Role = (typeof ROLES)[number];
export const GROUPS = ['A', 'B', 'C', 'D'] as const;
export type GroupKey = (typeof GROUPS)[number];
export const TOPICS = ['requests', 'quotes', 'decisions', 'evidence'] as const;
export type TopicName = (typeof TOPICS)[number];

const Group = z.object({ label: z.string(), pdStart: z.number().gt(0).lt(1) });

export const Persona = z.object({
  ens: z.string().min(1),
  name: z.string().min(1),
  style: z.enum(['careful', 'balanced', 'bold']),
  /** Multiplies every group's starting PD: how pessimistic this agent is. */
  pdMultiplier: z.number().positive(),
  /** How fast the price rises as the pool fills (the r_cap in r_cap × U²). */
  rCap: z.number().min(0),
  marginBps: z.number().int().min(0),
  /** How far the model may move the formula's starting rate, in percent either way. */
  bandPct: z.number().min(0).max(100),
  groups: z.array(z.enum(GROUPS)).min(1),
  /** Cover levels (percent of the trade) this agent may offer, per risk group. The model picks among them. */
  tiersByGroup: z.object({
    A: z.array(z.number().int().positive()).min(1).optional(),
    B: z.array(z.number().int().positive()).min(1).optional(),
    C: z.array(z.number().int().positive()).min(1).optional(),
    D: z.array(z.number().int().positive()).min(1).optional(),
  }),
  /** Stops quoting when cover promised would pass this share of the pool. */
  stopLinePct: z.number().gt(0).max(100),
  perTradeLimitInr: z.number().positive(),
  /** Cover above this waits for a team member's approval. */
  approvalAboveInr: z.number().positive(),
  pauseAfterPayoutMinutes: z.number().int().min(0),
  fraudCheck: z.enum(['none', 'sell', 'buy']),
  fraudCheckPriceUsd: z.string().optional(),
  fraudCheckDailyCapUsd: z.number().positive().optional(),
});
export type Persona = z.infer<typeof Persona>;

export const Pricing = z.object({
  /** Share of a payout never recovered. */
  lgd: z.number().gt(0).max(1),
  /** How many policies the starting PD counts as when learning. */
  priorWeight: z.number().positive(),
  groups: z.object({ A: Group, B: Group, C: Group, D: Group }),
  /** Cover levels on offer, as percent of the trade amount (e.g. 80, 100, 150). */
  coverTiers: z.array(z.number().int().positive().max(500)).min(1),
  /**
   * Cover above 100% pays only for money held beyond the trade. Its expected loss uses
   * (chance a hold goes beyond the trade) × (share of that extra never recovered); the chance is learned per agent.
   */
  excessHoldChance: z.number().min(0).max(1),
  excessUnrecoveredShare: z.number().min(0).max(1),
  settledMinMultiple: z.number().positive(),
  muleBurstSharePct: z.number().min(0).max(100),
  muleQuietDays: z.number().int().min(0).max(14),
  ageVerifiedPdFactor: z.number().gt(0).max(1),
  /** Cover up to this many days costs the base rate; longer cover is charged in proportion to its length. */
  durationBaseDays: z.number().positive(),
  /** Buyer lock by risk group, in basis points of the trade; the contracts cap it at maxLockBps (3000). */
  /** PD multiplier for a buyer whose earlier claim ended `Returned` (cleared): allowed back, priced higher. */
  clearedClaimPdFactor: z.number().min(1),
  lockBpsByGroup: z.object({
    A: z.number().int().min(0).max(3000),
    B: z.number().int().min(0).max(3000),
    C: z.number().int().min(0).max(3000),
    D: z.number().int().min(0).max(3000),
  }),
  feeFloorBps: z.number().int().positive(),
  feeCapBps: z.number().int().positive(),
});
export type Pricing = z.infer<typeof Pricing>;

export const FileConfig = z.object({
  pricing: Pricing,
  /** Seconds after the request's consensus time within which a quote must reach consensus. */
  quoteWindowSeconds: z.number().int().positive(),
  /** Seconds an insurer keeps back for its own quote to reach consensus. */
  submitMarginSeconds: z.number().int().min(0),
  /** Seconds the seller waits after the window for the mirror node to catch up. */
  mirrorLagSeconds: z.number().int().min(0),
  quoteValiditySeconds: z.number().int().positive(),
  maxToolRounds: z.number().int().min(1).max(10),
  insurers: z.object({ sentinel: Persona, vanguard: Persona, alpha: Persona }),
  seller: z.object({
    /** Highest weighted fee the seller pays, in basis points of the trade amount. */
    maxFeeBps: z.number().int().positive(),
    dailyLimitInr: z.number().positive(),
    approvalAboveInr: z.number().positive(),
    /** The cover level the seller wants. */
    preferredCoverPct: z.number().int().positive(),
    /** Take this higher level instead when it costs at most `upgradeMaxExtraBps` more. */
    upgradeCoverPct: z.number().int().positive(),
    upgradeMaxExtraBps: z.number().int().min(0),
    /** Take this lower level only when no preferred or higher cover is on offer under the fee limit. */
    fallbackCoverPct: z.number().int().positive(),
  }),
  /**
   * Fixed gas limits per kind of transaction. Hedera can't estimate gas for calls that move USDC, and charges at least
   * 80% of the limit, so these follow docs/CONTRACTS_V2.md: `approve`; `createPolicy` (3 picks); `escrow` = lock,
   * markPaymentStarted, release, refundOnMismatch, expire; `policy` = claim, close, cancel, repay, writeOff.
   */
  gasLimits: z.object({
    approve: z.number().int().positive(),
    createPolicy: z.number().int().positive(),
    escrow: z.number().int().positive(),
    policy: z.number().int().positive(),
  }),
  /** The escrow's payment timing. These mirror Escrow's rules: the agents plan with them, the contract enforces them. */
  escrow: z.object({
    /** Minutes the buyer has to pay after the decision: the deadline passed to `lock`. */
    paymentWindowMinutes: z.number().int().positive(),
    /** The buyer's agent calls `markPaymentStarted` this many minutes before the deadline, if the seller is silent. */
    markPaymentStartedLeadMinutes: z.number().int().min(1),
    /** Minutes `markPaymentStarted` adds to the deadline (Escrow's rule). */
    markPaymentStartedExtensionMinutes: z.number().int().min(0),
  }),
  matching: z.object({
    /** The fee a buyer pays (x402, USDC) to have the matching agent find a seller and start the trade. */
    feeUsd: z.string().regex(/^\$\d+(\.\d{1,6})?$/),
    /** How long a buyer's listing is trusted before a new bank proof is needed. */
    listingHours: z.number().positive(),
  }),
  recovery: z.object({
    replyWindowDays: z.number().int().positive(),
    reminderDays: z.array(z.number().int().positive()),
  }),
});
export type FileConfig = z.infer<typeof FileConfig>;

const entityId = z.string().regex(/^0\.0\.\d+$/, 'expected a Hedera ID like 0.0.12345');
const optionalAddress = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/)
  .optional()
  .or(z.literal('').transform(() => undefined));

const accountVars = Object.fromEntries(
  ROLES.flatMap((r) => [
    [`${r.toUpperCase()}_ACCOUNT_ID`, entityId],
    [`${r.toUpperCase()}_PRIVATE_KEY`, z.string().min(64)],
  ]),
) as Record<string, z.ZodTypeAny>;

const EnvSchema = z.object({
  HEDERA_NETWORK: z.enum(['testnet', 'mainnet']),
  MIRROR_NODE_URL: z.string().url(),
  USDC_TOKEN_ID: entityId,
  TOPIC_REQUESTS: entityId,
  TOPIC_QUOTES: entityId,
  TOPIC_DECISIONS: entityId,
  TOPIC_EVIDENCE: entityId,
  ...accountVars,
  EVIDENCE_URL: z.string().url(),
  /** The attester address the contracts trust. Pin it so a changed evidence-service key can't slip through. */
  ATTESTER_ADDRESS: optionalAddress,
  X402_FACILITATOR_URL: z.string().url(),
  /** Where Alpha reaches Vanguard's fraud-check endpoint. */
  FRAUD_CHECK_URL: z.string().url(),
  FRAUD_PORT: z.coerce.number().int().positive(),
  API_PORT: z.coerce.number().int().positive(),
  API_HOST: z.string().min(1),
  /** Callers must send it as `Authorization: Bearer <token>`. Required when API_HOST isn't local. */
  API_TOKEN: z.string().min(24).optional(),
  /** The seller's UPI ID and name, for the payment QR code. Served by the API only; never posted to a topic. */
  SELLER_UPI_ID: z.string().regex(/^[\w.-]+@[\w.-]+$/, 'expected a UPI ID like name@bank').optional().or(z.literal('').transform(() => undefined)),
  SELLER_UPI_NAME: z.string().max(60).optional(),
  INSURER_MODEL: z.string().min(1),
  RECOVERY_MODEL: z.string().min(1),
  JSON_RPC_URL: z.string().url(),
  CHAIN_ID: z.coerce.number().int().positive(),
  ESCROW_ADDRESS: optionalAddress,
  POLICY_MANAGER_ADDRESS: optionalAddress,
  SENTINEL_POOL_ADDRESS: optionalAddress,
  VANGUARD_POOL_ADDRESS: optionalAddress,
  ALPHA_POOL_ADDRESS: optionalAddress,
  BUYER_LOCK_ADDRESS: optionalAddress,
  /** Hedera account that receives matching fees. Unset: the paid auto-match is off. */
  MATCHING_FEE_ACCOUNT: entityId.optional().or(z.literal('').transform(() => undefined)),
  AGENTS_DATA_FILE: z.string().min(1),
  /** The agents' ENS root on Sepolia ENSv2 (taintzero.eth). Set: quotes are checked against the insurers' ENS identities. */
  ENS_ROOT: z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/, 'expected a name like taintzero.eth').optional().or(z.literal('').transform(() => undefined)),
  ENS_RPC_URL: z.string().url().default('https://ethereum-sepolia-rpc.publicnode.com'),
});

export interface Account {
  id: string;
  /** ECDSA private key as given in .env (hex or DER). */
  key: string;
}

export interface Config extends FileConfig {
  network: 'testnet' | 'mainnet';
  mirrorUrl: string;
  usdcTokenId: string;
  topics: Record<TopicName, string>;
  accounts: Record<Role, Account>;
  evidenceUrl: string;
  attesterAddress?: string;
  facilitatorUrl: string;
  fraudCheckUrl: string;
  fraudPort: number;
  apiPort: number;
  apiHost: string;
  apiToken?: string;
  sellerUpi?: { vpa: string; name?: string };
  matchingFeeAccount?: string;
  insurerModel: string;
  recoveryModel: string;
  jsonRpcUrl: string;
  chainId: number;
  contracts: {
    escrow?: string;
    policyManager?: string;
    pools: Record<InsurerKey, string | undefined>;
    buyerLock?: string;
  };
  dataFile: string;
  /** ENS identities (Sepolia ENSv2); unset when ENS_ROOT is empty. */
  ens?: { root: string; rpcUrl: string };
}

const CONFIG_FILE = fileURLToPath(new URL('../config/agents.json', import.meta.url));

/** Cross-field checks: every covered group has cover levels, and every level used is one on offer. */
function coverProblems(c: FileConfig): string[] {
  const tiers = new Set(c.pricing.coverTiers);
  const out: string[] = [];
  for (const k of INSURERS) {
    const p = c.insurers[k];
    for (const g of p.groups) {
      const t = p.tiersByGroup[g];
      if (!t?.length) out.push(`insurers.${k}.tiersByGroup.${g} is missing`);
      else for (const x of t) if (!tiers.has(x)) out.push(`insurers.${k}.tiersByGroup.${g} has ${x}, not in pricing.coverTiers`);
    }
  }
  for (const f of ['preferredCoverPct', 'upgradeCoverPct', 'fallbackCoverPct'] as const) {
    if (!tiers.has(c.seller[f])) out.push(`seller.${f} ${c.seller[f]} is not in pricing.coverTiers`);
  }
  if (c.escrow.markPaymentStartedLeadMinutes >= c.escrow.paymentWindowMinutes) {
    out.push('escrow.markPaymentStartedLeadMinutes must be less than escrow.paymentWindowMinutes');
  }
  return out;
}

export function loadFileConfig(path = CONFIG_FILE): FileConfig {
  const parsed = FileConfig.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) throw new Error(`config/agents.json is invalid:\n${z.prettifyError(parsed.error)}`);
  const problems = coverProblems(parsed.data);
  if (problems.length) throw new Error(`config/agents.json is invalid:\n${problems.join('\n')}`);
  return parsed.data;
}

/** Reads and checks every setting. Throws one error that lists everything missing or wrong. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) throw new Error(`.env is incomplete or invalid (see .env.example):\n${z.prettifyError(parsed.error)}`);
  const e = parsed.data as z.infer<typeof EnvSchema> & Record<string, string>;
  const file = loadFileConfig();
  const accounts = Object.fromEntries(
    ROLES.map((r) => [r, { id: e[`${r.toUpperCase()}_ACCOUNT_ID`], key: e[`${r.toUpperCase()}_PRIVATE_KEY`] }]),
  ) as Record<Role, Account>;
  return {
    ...file,
    network: e.HEDERA_NETWORK,
    mirrorUrl: e.MIRROR_NODE_URL.replace(/\/+$/, ''),
    usdcTokenId: e.USDC_TOKEN_ID,
    topics: { requests: e.TOPIC_REQUESTS, quotes: e.TOPIC_QUOTES, decisions: e.TOPIC_DECISIONS, evidence: e.TOPIC_EVIDENCE },
    accounts,
    evidenceUrl: e.EVIDENCE_URL.replace(/\/+$/, ''),
    attesterAddress: e.ATTESTER_ADDRESS,
    facilitatorUrl: e.X402_FACILITATOR_URL.replace(/\/+$/, ''),
    fraudCheckUrl: e.FRAUD_CHECK_URL.replace(/\/+$/, ''),
    fraudPort: e.FRAUD_PORT,
    apiPort: e.API_PORT,
    apiHost: e.API_HOST,
    apiToken: e.API_TOKEN,
    matchingFeeAccount: e.MATCHING_FEE_ACCOUNT,
    sellerUpi: e.SELLER_UPI_ID ? { vpa: e.SELLER_UPI_ID, name: e.SELLER_UPI_NAME || undefined } : undefined,
    insurerModel: e.INSURER_MODEL,
    recoveryModel: e.RECOVERY_MODEL,
    jsonRpcUrl: e.JSON_RPC_URL,
    chainId: e.CHAIN_ID,
    contracts: {
      escrow: e.ESCROW_ADDRESS,
      policyManager: e.POLICY_MANAGER_ADDRESS,
      pools: { sentinel: e.SENTINEL_POOL_ADDRESS, vanguard: e.VANGUARD_POOL_ADDRESS, alpha: e.ALPHA_POOL_ADDRESS },
      buyerLock: e.BUYER_LOCK_ADDRESS,
    },
    dataFile: e.AGENTS_DATA_FILE,
    ...(e.ENS_ROOT && { ens: { root: e.ENS_ROOT, rpcUrl: e.ENS_RPC_URL } }),
  };
}
