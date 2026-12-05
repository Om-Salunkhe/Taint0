// Contract calls through Hedera's JSON-RPC relay (ethers v6), against Taint Zero contracts v2
// (docs/CONTRACTS_V2.md): PolicyManager, Escrow and one InsurancePool per insurer, keyed by trade ID. Every call
// checks that its address is set in .env and throws `ContractsNotReady` otherwise, so the workflows record
// "waiting for contracts" instead of pretending a step happened. Hedera can't estimate gas for calls that move USDC,
// so every transaction sends the fixed gas limit from config/agents.json (`gasLimits`).

import { TokenId } from '@hiero-ledger/sdk';
import { Contract, Interface, JsonRpcProvider, type Wallet } from 'ethers';
import type { Attestation, HoldAttestation, WalletPass } from './evidence.js';
import type { Config, Role } from './config.js';
import { evmWallet } from './keys.js';
import type { QuoteStatement } from './quote.js';

const ATT =
  'tuple(string tradeId,string check,bool pass,bytes32 buyerId,bytes32 utrHash,bool salary,bool ageVerified,uint64 proofTimestamp,uint64 attestedAt,uint64 expiresAt)';
const PASS =
  'tuple(string tradeId,address buyerWallet,address sellerWallet,bytes32 buyerId,bool salary,bool ageVerified,uint64 proofTimestamp,uint64 attestedAt,uint64 expiresAt)';
const HOLD = 'tuple(string tradeId,bytes32 holdRefHash,bytes32 utrHash,uint64 amountPaise,uint64 holdDate,uint64 attestedAt,uint64 expiresAt)';
const OFFER = 'tuple(uint16 coverPct,uint32 feeBps,uint32 shareBps,uint32 startRateBps,uint16 lockBps)';
const QUOTE = `tuple(string tradeId,address insurer,address seller,uint64 tradeMicroUsdc,uint64 tradePaise,uint64 expiresAt,${OFFER}[] offers)`;
/** One insurer's signed menu, the offer taken from it, and the share of the cover taken (≤ that offer's share). */
const PICK = `tuple(${QUOTE} quote,bytes signature,uint8 offerIndex,uint32 takeShareBps)`;
const POLICY =
  'tuple(address seller,address buyer,uint64 tradeMicroUsdc,uint64 tradePaise,uint16 coverPct,uint8 status,bool writtenOff,uint64 coverDuration,uint64 createdAt,uint64 lockDeadline,uint64 startedAt,uint64 endsAt,uint256 cover,uint256 totalFee,uint256 claimPaid,bytes32 utrHash,bytes32 buyerId)';

export const ESCROW_ABI = [
  'function lock(string tradeId, address buyer, uint256 amount, uint64 deadline)',
  'function markPaymentStarted(string tradeId)',
  `function release(string tradeId, ${ATT} payment, bytes sig)`,
  `function refundOnMismatch(string tradeId, ${ATT} payment, bytes sig)`,
  'function expire(string tradeId)',
];

export const POLICY_MANAGER_ABI = [
  // cover = trade amount × coverPct / 100; each insurer's fee = trade amount × offer.feeBps × takeShareBps / 1e8.
  // The cover period (coverDuration seconds) starts at Escrow.release.
  `function createPolicy(string tradeId, uint16 coverPct, uint64 coverDuration, ${PICK}[] picks, ${PASS} pass, bytes passSig) returns (bytes32)`,
  'function cancel(string tradeId)',
  `function claim(string tradeId, ${HOLD} hold, bytes sig)`,
  'function close(string tradeId)',
  'function repay(uint256 amount)',
  'function writeOff(string tradeId, bytes32 evidenceHash)',
  `function getPolicy(string tradeId) view returns (${POLICY})`,
  'function claimGrace() view returns (uint64)',
  'function minCoverDuration() view returns (uint64)',
  'function maxCoverDuration() view returns (uint64)',
  'function debtOf(address seller) view returns (uint256)',
  'function withdrawMargin(address to)',
  'function marginOwed(address insurer) view returns (uint256)',
];

/** BuyerLock (contracts v3): holds the part of the trade kept back from the buyer. */
export const BUYER_LOCK_ABI = [
  'function releaseLocked(string tradeId)',
  'function withdrawBuyer(address to)',
  'function lockedOf(string tradeId) view returns (uint256 amount, uint64 releasableAt)',
  'function buyerOwed(address buyer) view returns (uint256)',
  'function reviewOf(string tradeId) view returns (uint8 state, uint64 deadline, bytes32 proposedEvidence)',
  'function openReview(string tradeId, bytes32 evidenceHash)',
  'function proposeForfeit(string tradeId, bytes32 evidenceHash)',
  'function finalizeReview(string tradeId)',
];

/** BuyerLock's verdict on a trade (enum Disposition). */
export const REVIEW_STATES = ['None', 'Pending', 'Returned', 'Forfeited'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];
export interface ReviewView {
  state: ReviewState;
  /** Unix seconds; 0 when no review was ever opened. */
  deadline: number;
  /** Evidence hash of a forfeit waiting for the team owner, or undefined. */
  proposed?: string;
}

export const POOL_ABI = ['function getPoolMetrics() view returns (uint256 balance, uint256 reserved)'];

const POLICY_MANAGER = new Interface(POLICY_MANAGER_ABI);

const ERC20_ABI = [
  'function approve(address spender, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
];

/** PolicyManager's policy status (enum Status). */
export const POLICY_STATUS = ['None', 'Created', 'Locked', 'Active', 'Claimed', 'Closed', 'Cancelled'] as const;
export type PolicyStatus = (typeof POLICY_STATUS)[number];

/** A policy as PolicyManager.getPolicy returns it (the fields the agents use). */
export interface PolicyView {
  status: PolicyStatus;
  seller: string;
  buyer: string;
  lockDeadline: number;
  /** When the cover started (release), unix seconds; 0 before. */
  startedAt: number;
  /** When the cover ends, unix seconds; 0 before release. */
  endsAt: number;
  cover: bigint;
  claimPaid: bigint;
  writtenOff: boolean;
}

export class ContractsNotReady extends Error {
  constructor(what: string) {
    super(`waiting for contracts: ${what} address is not set in .env`);
  }
}

/** One insurer's part of a policy, as `createPolicy` takes it. */
export interface Pick {
  quote: QuoteStatement;
  signature: string;
  offerIndex: number;
  takeShareBps: number;
}

const att = (a: Attestation) => ({ ...a.statement });

export class Chain {
  readonly provider: JsonRpcProvider;

  constructor(private readonly cfg: Config) {
    this.provider = new JsonRpcProvider(cfg.jsonRpcUrl, cfg.chainId, { staticNetwork: true });
  }

  get ready() {
    return !!(this.cfg.contracts.escrow && this.cfg.contracts.policyManager);
  }

  private wallet(role: Role): Wallet {
    return evmWallet(this.cfg.accounts[role].key).connect(this.provider);
  }

  private escrow(role: Role) {
    if (!this.cfg.contracts.escrow) throw new ContractsNotReady('ESCROW_ADDRESS');
    return new Contract(this.cfg.contracts.escrow, ESCROW_ABI, this.wallet(role));
  }

  private policyManager(role?: Role) {
    if (!this.cfg.contracts.policyManager) throw new ContractsNotReady('POLICY_MANAGER_ADDRESS');
    return new Contract(this.cfg.contracts.policyManager, POLICY_MANAGER_ABI, role ? this.wallet(role) : this.provider);
  }

  /** USDC as an ERC-20 at its long-zero address. */
  get usdcAddress() {
    const evm = TokenId.fromString(this.cfg.usdcTokenId).toEvmAddress();
    return evm.startsWith('0x') ? evm : `0x${evm}`;
  }

  private gas(kind: keyof Config['gasLimits']) {
    return { gasLimit: this.cfg.gasLimits[kind] };
  }

  private async send(tx: Promise<{ hash: string; wait: () => Promise<unknown> }>) {
    const sent = await tx;
    await sent.wait();
    return sent.hash;
  }

  /** Approves `spender` to pull `amount` USDC from `role`'s account, if the current allowance is lower. */
  async ensureAllowance(role: Role, spender: string, amount: bigint) {
    const w = this.wallet(role);
    const usdc = new Contract(this.usdcAddress, ERC20_ABI, w);
    const current = (await usdc.allowance(w.address, spender)) as bigint;
    if (current >= amount) return undefined;
    return this.send(usdc.approve(spender, amount, this.gas('approve')));
  }

  /**
   * Creates the policy from the chosen picks and the buyer's wallet pass. PolicyManager holds the fees until release,
   * so the seller approves PolicyManager for them; the cover period (`coverDuration` seconds) starts at release.
   */
  async createPolicy(tradeId: string, coverPct: number, coverDuration: number, picks: Pick[], pass: WalletPass) {
    const pm = this.policyManager('seller');
    const feeMicro = picks.reduce((s, p) => {
      const offer = p.quote.offers[p.offerIndex];
      return s + (BigInt(p.quote.tradeMicroUsdc) * BigInt(offer.feeBps) * BigInt(p.takeShareBps)) / 100_000_000n;
    }, 0n);
    await this.ensureAllowance('seller', this.cfg.contracts.policyManager!, feeMicro);
    return this.send(pm.createPolicy(tradeId, coverPct, coverDuration, picks, { ...pass.statement }, pass.signature, this.gas('createPolicy')));
  }

  /** Locks the trade's USDC in escrow. It must be exactly the policy's amount and buyer, within its lock window. */
  async lock(tradeId: string, buyerEvm: string, amountMicro: bigint, deadline: number) {
    const escrow = this.escrow('seller');
    await this.ensureAllowance('seller', this.cfg.contracts.escrow!, amountMicro);
    return this.send(escrow.lock(tradeId, buyerEvm, amountMicro, deadline, this.gas('escrow')));
  }

  /** A policy never locked within its lock window: anyone may cancel it, and the seller gets the fees back. */
  cancel(role: Role, tradeId: string) {
    return this.send(this.policyManager(role).cancel(tradeId, this.gas('policy')));
  }

  markPaymentStarted(tradeId: string) {
    return this.send(this.escrow('buyer').markPaymentStarted(tradeId, this.gas('escrow')));
  }

  release(role: 'buyer' | 'seller', tradeId: string, payment: Attestation) {
    return this.send(this.escrow(role).release(tradeId, att(payment), payment.signature, this.gas('escrow')));
  }

  /**
   * A signed `payment_match` that failed: the USDC and the fees go back to the seller and the policy is cancelled.
   * Escrow accepts it from the buyer only, so a seller can't refund with an old failed match.
   */
  refundOnMismatch(tradeId: string, payment: Attestation) {
    return this.send(this.escrow('buyer').refundOnMismatch(tradeId, att(payment), payment.signature, this.gas('escrow')));
  }

  /** No release by the deadline: the USDC and the fees go back to the seller. Anyone may call it. */
  expire(role: Role, tradeId: string) {
    return this.send(this.escrow(role).expire(tradeId, this.gas('escrow')));
  }

  claim(tradeId: string, hold: HoldAttestation) {
    return this.send(this.policyManager('seller').claim(tradeId, { ...hold.statement }, hold.signature, this.gas('policy')));
  }

  /** The cover period and the claim grace ended with no claim: frees the cover. Anyone may call it. */
  close(role: Role, tradeId: string) {
    return this.send(this.policyManager(role).close(tradeId, this.gas('policy')));
  }

  /** The seller pays back what a claim paid out, once the bank lifts the hold. */
  async repay(amountMicro: bigint) {
    const pm = this.policyManager('seller');
    await this.ensureAllowance('seller', this.cfg.contracts.policyManager!, amountMicro);
    return this.send(pm.repay(amountMicro, this.gas('policy')));
  }

  /** The recovery agent proposes the write-off; the team owner confirms it with confirmWriteOff. */
  writeOff(tradeId: string, evidenceHash: string) {
    return this.send(this.policyManager('recovery').writeOff(tradeId, evidenceHash, this.gas('policy')));
  }

  async getPolicy(tradeId: string): Promise<PolicyView> {
    const p = (await this.policyManager().getPolicy(tradeId)) as Record<string, unknown>;
    return {
      status: POLICY_STATUS[Number(p.status)] ?? 'None',
      seller: String(p.seller).toLowerCase(),
      buyer: String(p.buyer).toLowerCase(),
      lockDeadline: Number(p.lockDeadline),
      startedAt: Number(p.startedAt),
      endsAt: Number(p.endsAt),
      cover: BigInt(p.cover as bigint),
      claimPaid: BigInt(p.claimPaid as bigint),
      writtenOff: Boolean(p.writtenOff),
    };
  }

  /** The cover lengths PolicyManager accepts, in seconds. */
  async coverDurationRange(): Promise<{ min: number; max: number }> {
    const pm = this.policyManager();
    const [min, max] = await Promise.all([pm.minCoverDuration(), pm.maxCoverDuration()]);
    return { min: Number(min), max: Number(max) };
  }

  /** Seconds after the cover ends during which a hold can still be claimed (PolicyManager.claimGrace). */
  async claimGrace(): Promise<number> {
    return Number(await this.policyManager().claimGrace());
  }

  /**
   * Whether `txHash` is a successful `PolicyManager.claim` for `tradeId`. Agents check this before they act on a posted
   * hold, rather than trusting the poster.
   */
  async claimSucceeded(txHash: string, tradeId: string): Promise<boolean> {
    const pm = this.cfg.contracts.policyManager;
    if (!pm) throw new ContractsNotReady('POLICY_MANAGER_ADDRESS');
    const [tx, receipt] = await Promise.all([this.provider.getTransaction(txHash), this.provider.getTransactionReceipt(txHash)]);
    if (!tx || !receipt || receipt.status !== 1 || tx.to?.toLowerCase() !== pm.toLowerCase()) return false;
    const call = POLICY_MANAGER.parseTransaction({ data: tx.data });
    return call?.name === 'claim' && call.args[0] === tradeId;
  }

  /** Margins PolicyManager has credited to this insurer and not yet paid out (micro-USDC). */
  async marginOwed(role: Role): Promise<bigint> {
    return BigInt(await this.policyManager().marginOwed(this.wallet(role).address));
  }

  /** Pays an insurer's credited margins to its own wallet. */
  withdrawMargin(role: Role) {
    return this.send(this.policyManager(role).withdrawMargin(this.wallet(role).address, this.gas('policy')));
  }

  private buyerLock(role?: Role) {
    if (!this.cfg.contracts.buyerLock) throw new ContractsNotReady('BUYER_LOCK_ADDRESS');
    return new Contract(this.cfg.contracts.buyerLock, BUYER_LOCK_ABI, role ? this.wallet(role) : this.provider);
  }

  /** The unused lock and the first second it can be released (0 before the escrow release). */
  async lockedOf(tradeId: string): Promise<{ amount: bigint; releasableAt: number }> {
    const [amount, releasableAt] = (await this.buyerLock().lockedOf(tradeId)) as [bigint, bigint];
    return { amount: BigInt(amount), releasableAt: Number(releasableAt) };
  }

  releaseLocked(tradeId: string) {
    return this.send(this.buyerLock('buyer').releaseLocked(tradeId, this.gas('policy')));
  }

  async buyerOwed(buyerEvm: string): Promise<bigint> {
    return BigInt(await this.buyerLock().buyerOwed(buyerEvm));
  }

  /** The buyer takes what BuyerLock has credited to it, to its own wallet. */
  withdrawBuyer() {
    return this.send(this.buyerLock('buyer').withdrawBuyer(this.wallet('buyer').address, this.gas('policy')));
  }

  async reviewOf(tradeId: string): Promise<ReviewView> {
    const [state, deadline, proposed] = (await this.buyerLock().reviewOf(tradeId)) as [bigint, bigint, string];
    return { state: REVIEW_STATES[Number(state)] ?? 'None', deadline: Number(deadline), ...(/^0x0+$/.test(proposed) ? {} : { proposed }) };
  }

  /** The recovery agent opens a review of a trade with no claim (once per trade), with the evidence's hash. */
  openReview(tradeId: string, evidenceHash: string) {
    return this.send(this.buyerLock('recovery').openReview(tradeId, evidenceHash, this.gas('policy')));
  }

  /** The recovery agent proposes a forfeit; the team owner confirms it on BuyerLock before the deadline. */
  proposeForfeit(tradeId: string, evidenceHash: string) {
    return this.send(this.buyerLock('recovery').proposeForfeit(tradeId, evidenceHash, this.gas('policy')));
  }

  /** After the review deadline anyone may close it as returned: not proven means returned. */
  finalizeReview(role: Role, tradeId: string) {
    return this.send(this.buyerLock(role).finalizeReview(tradeId, this.gas('policy')));
  }

  async poolMetrics(pool: string): Promise<{ balance: bigint; reserved: bigint }> {
    const c = new Contract(pool, POOL_ABI, this.provider);
    const [balance, reserved] = (await c.getPoolMetrics()) as [bigint, bigint];
    return { balance, reserved };
  }
}
