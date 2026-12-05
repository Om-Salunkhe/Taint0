// Client for the evidence service (apps/evidence), and local checks of every statement it signs. Agents never take
// the evidence service's word: each statement is re-verified here against the pinned attester address.

import type {
  Attestation,
  AttesterInfo,
  CheckId,
  EvidenceProof,
  HoldAttestation,
  RiskFeaturesAttestation,
  TradeEvidence,
  WalletPass,
} from '@taintzero/evidence/types';
import { TypedDataEncoder, verifyTypedData } from 'ethers';

export type Verified<T> = { ok: true; value: T } | { ok: false; reason: string };

export class EvidenceClient {
  private info?: Promise<AttesterInfo>;

  constructor(
    readonly baseUrl: string,
    /** The attester address the contracts trust. When unset, the service's own `GET /v1/attester` is used. */
    readonly pinnedSigner?: string,
  ) {}

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
      signal: init?.signal ?? AbortSignal.timeout(40_000),
    });
    const body = (await res.json().catch(() => ({}))) as T & { error?: { code: string; message?: string } };
    if (!res.ok) throw new EvidenceError(res.status, body.error?.code ?? 'HTTP_ERROR', body.error?.message);
    return body;
  }

  attester(): Promise<AttesterInfo> {
    this.info ??= this.request<AttesterInfo>('/v1/attester').then((info) => {
      if (this.pinnedSigner && info.signer.toLowerCase() !== this.pinnedSigner.toLowerCase()) {
        throw new Error(`Evidence service signs as ${info.signer}, but ATTESTER_ADDRESS is ${this.pinnedSigner}`);
      }
      return info;
    });
    this.info.catch(() => (this.info = undefined));
    return this.info;
  }

  /**
   * Starts a proof. For `pass_sbi`, `buyerWallet` becomes the policy's buyer and `sellerWallet` is the only seller who
   * can use the pass; the service signs a wallet pass only when both are set.
   */
  startProof(tradeId: string, body: { check: CheckId; amountInr: number; utr?: string; buyerName?: string; buyerWallet?: string; sellerWallet?: string }) {
    return this.request<EvidenceProof>(`/v1/trades/${encodeURIComponent(tradeId)}/proofs`, { method: 'POST', body: JSON.stringify(body) });
  }

  /** Long-polls a proof until it settles or `timeoutMs` passes; returns the last state either way. */
  async waitProof(id: string, timeoutMs: number): Promise<EvidenceProof> {
    const until = Date.now() + timeoutMs;
    let p = await this.request<EvidenceProof>(`/v1/proofs/${encodeURIComponent(id)}`);
    while (p.status === 'pending' && Date.now() < until) {
      const wait = Math.max(1, Math.min(25, Math.floor((until - Date.now()) / 1000)));
      p = await this.request<EvidenceProof>(`/v1/proofs/${encodeURIComponent(id)}?wait=${wait}`, { signal: AbortSignal.timeout((wait + 15) * 1000) });
    }
    return p;
  }

  async trade(tradeId: string): Promise<TradeEvidence | undefined> {
    try {
      return await this.request<TradeEvidence>(`/v1/trades/${encodeURIComponent(tradeId)}`);
    } catch (err) {
      if (err instanceof EvidenceError && err.status === 404) return undefined;
      throw err;
    }
  }
}

export class EvidenceError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
  ) {
    super(`${code}${message ? `: ${message}` : ''}`);
  }
}

const nowS = () => Math.floor(Date.now() / 1000);

function checkSigner(recovered: string, info: AttesterInfo): string | undefined {
  return recovered.toLowerCase() === info.signer.toLowerCase() ? undefined : 'signed by an unknown key';
}

/** EIP-712 hash of an `Attestation`, as the request message carries it. */
export const attestationHash = (info: AttesterInfo, a: Attestation) => TypedDataEncoder.hash(info.domain, info.types, a.statement);
export const riskHash = (info: AttesterInfo, r: RiskFeaturesAttestation) => TypedDataEncoder.hash(info.domain, info.riskFeatures.types, r.statement);
export const holdHash = (info: AttesterInfo, h: HoldAttestation) => TypedDataEncoder.hash(info.domain, info.hold.types, h.statement);

/** A `pass_sbi` attestation for this trade: signed by the attester, passed, not expired. */
export function verifyPass(info: AttesterInfo, tradeId: string, a: Attestation | undefined, now = nowS()): Verified<Attestation> {
  if (!a) return { ok: false, reason: 'no bank proof yet' };
  const s = a.statement;
  const bad =
    checkSigner(verifyTypedData(info.domain, info.types, s, a.signature), info) ??
    (s.tradeId !== tradeId ? 'proof is for another trade' : undefined) ??
    (s.check !== 'pass_sbi' ? `wrong check (${s.check})` : undefined) ??
    (!s.pass ? 'bank proof did not pass' : undefined) ??
    (s.expiresAt <= now ? 'bank proof expired' : undefined);
  return bad ? { ok: false, reason: bad } : { ok: true, value: a };
}

/**
 * The wallet pass PolicyManager.createPolicy takes: signed by the attester, for this trade and the same account as the
 * pass, not expired, and bound to `buyerWallet` (the wallet the escrow will pay) and `sellerWallet` when given.
 */
export function verifyWalletPass(
  info: AttesterInfo,
  tradeId: string,
  pass: Attestation,
  wp: WalletPass | undefined,
  buyerWallet?: string,
  sellerWallet?: string,
  now = nowS(),
): Verified<WalletPass> {
  if (!wp) return { ok: false, reason: 'no wallet pass (start pass_sbi with buyerWallet and sellerWallet)' };
  const s = wp.statement;
  const bad =
    checkSigner(verifyTypedData(info.domain, info.walletPass.types, s, wp.signature), info) ??
    (s.tradeId !== tradeId ? 'wallet pass is for another trade' : undefined) ??
    (s.buyerId !== pass.statement.buyerId ? 'wallet pass is for another account' : undefined) ??
    (buyerWallet && s.buyerWallet.toLowerCase() !== buyerWallet.toLowerCase() ? 'wallet pass is bound to another wallet' : undefined) ??
    (sellerWallet && s.sellerWallet.toLowerCase() !== sellerWallet.toLowerCase() ? 'wallet pass names another seller' : undefined) ??
    (s.expiresAt <= now ? 'wallet pass expired' : undefined);
  return bad ? { ok: false, reason: bad } : { ok: true, value: wp };
}

/** Risk numbers for this trade and the same buyer as the pass. Expiry is not checked: they are the pass's numbers. */
export function verifyRisk(info: AttesterInfo, tradeId: string, pass: Attestation, r: RiskFeaturesAttestation | undefined): Verified<RiskFeaturesAttestation | undefined> {
  if (!r) return { ok: true, value: undefined };
  const s = r.statement;
  const bad =
    checkSigner(verifyTypedData(info.domain, info.riskFeatures.types, s, r.signature), info) ??
    (s.tradeId !== tradeId ? 'risk numbers are for another trade' : undefined) ??
    (s.buyerId !== pass.statement.buyerId ? 'risk numbers are for another account' : undefined);
  return bad ? { ok: false, reason: bad } : { ok: true, value: r };
}

/** The both-sides UPI match for this trade. */
export function verifyPayment(info: AttesterInfo, tradeId: string, a: Attestation | undefined): Verified<Attestation> {
  if (!a) return { ok: false, reason: 'no payment match yet' };
  const s = a.statement;
  const bad =
    checkSigner(verifyTypedData(info.domain, info.types, s, a.signature), info) ??
    (s.tradeId !== tradeId ? 'payment match is for another trade' : undefined) ??
    (s.check !== 'payment_match' ? `wrong check (${s.check})` : undefined) ??
    (!s.pass ? 'payment did not match' : undefined);
  return bad ? { ok: false, reason: bad } : { ok: true, value: a };
}

/**
 * A both-sides UPI match for this trade that the evidence service signed as failed: the proofs on both sides passed,
 * but they don't describe the same payment from the proven account. Escrow.refundOnMismatch takes it.
 */
export function verifyFailedPayment(info: AttesterInfo, tradeId: string, a: Attestation | undefined): Verified<Attestation> {
  if (!a) return { ok: false, reason: 'no payment match yet' };
  const s = a.statement;
  const bad =
    checkSigner(verifyTypedData(info.domain, info.types, s, a.signature), info) ??
    (s.tradeId !== tradeId ? 'payment match is for another trade' : undefined) ??
    (s.check !== 'payment_match' ? `wrong check (${s.check})` : undefined) ??
    (s.pass ? 'payment matched' : undefined);
  return bad ? { ok: false, reason: bad } : { ok: true, value: a };
}

/** The evidence service's rule that fails when the Demo Bank row shows the hold as lifted. */
export const HOLD_ACTIVE_RULE = 'Hold is active';

/**
 * Reads a finished `hold_demo` re-check. `lifted`: the signed result failed, and the only required rule that failed is
 * the hold being active, so the hold row is still there but lifted. `held`: the hold is still active. Anything else
 * (a failed sign-in, a row that can't be read) is `unclear`, and nothing is repaid on it.
 */
export function holdRecheckOutcome(info: AttesterInfo, tradeId: string, p: EvidenceProof): 'lifted' | 'held' | 'unclear' {
  if (p.status !== 'success' || !p.attestation || !p.rules) return 'unclear';
  const s = p.attestation.statement;
  const signed = !checkSigner(verifyTypedData(info.domain, info.types, s, p.attestation.signature), info) && s.tradeId === tradeId && s.check === 'hold_demo';
  if (!signed || s.pass !== p.pass) return 'unclear';
  if (s.pass) return 'held';
  const failed = p.rules.filter((r) => r.kind === 'required' && !r.pass).map((r) => r.rule);
  return failed.length === 1 && failed[0] === HOLD_ACTIVE_RULE ? 'lifted' : 'unclear';
}

/** A hold for this trade that names the trade's UTR (the payment match's UTR hash). */
export function verifyHold(info: AttesterInfo, tradeId: string, h: HoldAttestation | undefined, paymentUtrHash: string): Verified<HoldAttestation> {
  if (!h) return { ok: false, reason: 'no passing hold proof' };
  const s = h.statement;
  const bad =
    checkSigner(verifyTypedData(info.domain, info.hold.types, s, h.signature), info) ??
    (s.tradeId !== tradeId ? 'hold proof is for another trade' : undefined) ??
    (s.utrHash !== paymentUtrHash ? "hold doesn't name this trade's UTR" : undefined);
  return bad ? { ok: false, reason: bad } : { ok: true, value: h };
}

export type { TradeEvidence, EvidenceProof, Attestation, AttesterInfo, HoldAttestation, RiskFeaturesAttestation, WalletPass };
