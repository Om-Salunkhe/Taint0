// Public API types of the evidence service. A UI imports these with:
//   import type { EvidenceProof } from '@taintzero/evidence/types';
// Nothing here depends on the server code, so any frontend can use it.

/** The proofs the service can run. */
export type CheckId =
  /** Proof 1, buyer: account number, holder name, lowest balance over 14 days. Age is a signed risk factor. */
  | 'pass_sbi'
  /** Buyer: holder name (and the opening date if the bank shows one). */
  | 'details_sbi'
  /** Buyer: account age from an old SBI statement email. Experimental. */
  | 'age_email_sbi'
  /** Proof 2, buyer: the UPI payment left the buyer's SBI account. */
  | 'upi_sent_sbi'
  /** Proof 2, seller: the UPI payment arrived in the seller's SBI account. */
  | 'upi_received_sbi'
  /** Proof 2, seller on ICICI. Experimental: ICICI sign-in doesn't complete in the verification browser yet. */
  | 'upi_received_icici'
  /** Proof 2, seller on Kotak Mahindra Bank net banking. Experimental until it passes on a real account. */
  | 'upi_received_kotak'
  /** Proof 3, seller: an active hold naming the trade's UTR, on the labelled Demo Bank test page. */
  | 'hold_demo';

export type Party = 'buyer' | 'seller';

/** One entry of `GET /v1/checks`. */
export interface CheckInfo {
  id: CheckId;
  name: string;
  party: Party;
  /** `DEMO` is the labelled Demo Bank test bank, not a real bank. */
  bank: 'SBI' | 'ICICI' | 'KOTAK' | 'DEMO';
  /** `working`: passed on real accounts. `experimental`: built, not yet passing end to end. */
  status: 'working' | 'experimental';
  description: string;
  /** Request fields this check uses besides `amountInr`. */
  uses: ('utr' | 'buyerName' | 'buyerWallet' | 'sellerWallet')[];
}

/** Body of `POST /v1/trades/:tradeId/proofs`. */
export interface StartProofRequest {
  check: CheckId;
  /** Trade amount in rupees. Fixed per trade: every proof of a trade must send the same amount. */
  amountInr: number;
  /** UPI reference (UTR) of the payment, for the UPI checks. Optional: without it, the newest row with the amount is used. */
  utr?: string;
  /** Buyer's trading name, for `pass_sbi`/`details_sbi`. When set, the holder name must match it. */
  buyerName?: string;
  /**
   * Buyer's wallet (0x address), for `pass_sbi`. When it and `sellerWallet` are set and the check passes, the result
   * also carries a `walletPass` bound to both. PolicyManager accepts only the wallet pass, so set both for on-chain trades.
   */
  buyerWallet?: string;
  /** The seller's wallet (0x address) the buyer is trading with, for `pass_sbi`. Only this seller can use the pass. */
  sellerWallet?: string;
}

export type ProofStatus = 'pending' | 'success' | 'rejected' | 'error' | 'cancelled' | 'expired';

/** One rule the attester applied. Bank values never appear in `note`. */
export interface RuleResult {
  rule: string;
  pass: boolean;
  /** `required` rules decide `pass`. `risk` is signed for underwriters to price. `bonus` is extra credit. */
  kind: 'required' | 'risk' | 'bonus';
  note?: string;
}

/** The EIP-712 message the attester signs (primary type `Attestation`). */
export interface AttestationStatement {
  tradeId: string;
  /** A CheckId, or `payment_match` for the both-sides UPI match. */
  check: string;
  pass: boolean;
  /** Private buyer ID: one per bank account, stable across trades. Zero hash when not a buyer proof. */
  buyerId: string;
  /** Hash of the UPI UTR, for the contract's used-UTR registry. Zero hash when not a UPI proof. */
  utrHash: string;
  salary: boolean;
  /** Whether the 6-month account age was proven. Unproven raises the premium instead of blocking. */
  ageVerified: boolean;
  /** Unix seconds. */
  proofTimestamp: number;
  attestedAt: number;
  /** attestedAt + 30 minutes. Contracts reject expired attestations. */
  expiresAt: number;
}

export interface Attestation {
  statement: AttestationStatement;
  /** 65-byte secp256k1 signature over the EIP-712 hash, 0x-hex. Check with ecrecover / verifyTypedData. */
  signature: string;
  /** Attester address that signed it. */
  signer: string;
}

/**
 * Rounded risk numbers from the `pass_sbi` statement rows (EIP-712 primary type `RiskFeatures`). Signed only when
 * the rows read cover the last 14 days. Rounded so the real balance stays private. Checked by the insurer agents
 * off-chain; the contracts never see it.
 */
export interface RiskFeaturesStatement {
  tradeId: string;
  /** Same private buyer ID as the trade's `pass_sbi` attestation. */
  buyerId: string;
  /** Lowest end-of-day balance in 14 days ÷ trade amount, rounded down to 0, 1, 2, 5 or 10. */
  balanceMultiple: number;
  /** Share of today's balance that arrived as non-salary credits in the last 3 days, 0–100 in steps of 10. */
  burstSharePct: number;
  /** Days in the last 14 (IST) with no transaction. */
  quietDays: number;
  attestedAt: number;
  expiresAt: number;
}

export interface RiskFeaturesAttestation {
  statement: RiskFeaturesStatement;
  signature: string;
  signer: string;
}

/** An active hold that names the trade's UTR (EIP-712 primary type `HoldAttestation`), for the claim. */
export interface HoldStatement {
  tradeId: string;
  /** Keyed hash of the hold reference: one claim per hold. */
  holdRefHash: string;
  /** Keyed hash of the UTR, the same hash the payment attestations carry. */
  utrHash: string;
  /** Amount held, in paise. */
  amountPaise: number;
  /** Unix seconds of the hold date. */
  holdDate: number;
  attestedAt: number;
  expiresAt: number;
}

export interface HoldAttestation {
  statement: HoldStatement;
  signature: string;
  signer: string;
}

/**
 * A passed `pass_sbi` bound to the buyer's wallet (EIP-712 primary type `PassAttestation`). Signed only for a passed
 * `pass_sbi` started with `buyerWallet` and `sellerWallet`, so it has no `check` or `pass` field. Same timestamps as the proof's
 * `Attestation`. PolicyManager consumes it through `AttestationVerifier.verifyWalletPass`.
 */
export interface PassStatement {
  tradeId: string;
  /** The wallet the buyer gave when starting the proof. The contract accepts the pass only for this buyer. */
  buyerWallet: string;
  /** The seller the buyer named. PolicyManager accepts the pass only from this seller. */
  sellerWallet: string;
  buyerId: string;
  salary: boolean;
  ageVerified: boolean;
  proofTimestamp: number;
  attestedAt: number;
  expiresAt: number;
}

export interface WalletPass {
  statement: PassStatement;
  signature: string;
  signer: string;
}

/** One extra EIP-712 type the attester signs with the same key and domain. */
export interface TypedDataSpec {
  primaryType: string;
  types: Record<string, { name: string; type: string }[]>;
}

/** A proof session. Returned by `POST /v1/trades/:tradeId/proofs` and `GET /v1/proofs/:id`. */
/** The Reclaim proof(s) an attestation was made from. */
export interface ReclaimLink {
  identifiers: string[];
  proofHash: string;
}

export interface EvidenceProof {
  id: string;
  tradeId: string;
  check: CheckId;
  status: ProofStatus;
  /** Open this for the user: Reclaim's page where they sign in to their bank. */
  verificationUrl: string;
  createdAt: string;
  updatedAt: string;
  /** Set when status is `success`. */
  pass?: boolean;
  rules?: RuleResult[];
  attestation?: Attestation;
  /** `pass_sbi` only, when the rows cover 14 days: the signed risk numbers. */
  riskFeatures?: RiskFeaturesAttestation;
  /** Passed `pass_sbi` started with `buyerWallet`: the wallet-bound pass the escrow consumes. */
  walletPass?: WalletPass;
  /** `hold_demo` only, when it passed: the signed hold for the claim. */
  hold?: HoldAttestation;
  /**
   * Links this attestation to the Reclaim proof behind it: the Reclaim claim identifiers (public hashes Reclaim's own
   * verifier checks) and keccak256 of them, sorted and comma-joined. The agents post the hash beside the attestation.
   */
  reclaim?: ReclaimLink;
  /** Set on any other final status. */
  error?: { code: string };
}

/** `GET /v1/trades/:tradeId`: everything proven for a trade so far. */
export interface TradeEvidence {
  tradeId: string;
  amountInr: number;
  /** Latest finished result per check. */
  proofs: Partial<Record<CheckId, { proofId: string; pass: boolean; attestation: Attestation; reclaim?: ReclaimLink }>>;
  /** Proof 1 (from `pass_sbi`) once it has run. */
  pass?: {
    pass: boolean;
    ageVerified: boolean;
    salary: boolean;
    attestation: Attestation;
    riskFeatures?: RiskFeaturesAttestation;
    walletPass?: WalletPass;
    reclaim?: ReclaimLink;
  };
  /** Both-sides UPI match, once the buyer's and the seller's UPI proofs are in. */
  payment?: { pass: boolean; rules: RuleResult[]; attestation: Attestation; /** The UPI proofs it was matched from. */ reclaim?: ReclaimLink };
  /** Proof 3 (from `hold_demo`) once it has run; `hold` is set only when it passed. */
  hold?: { pass: boolean; attestation: Attestation; hold?: HoldAttestation; reclaim?: ReclaimLink };
}

/** `GET /v1/attester`: what a contract or verifier needs to check signatures. */
export interface AttesterInfo {
  signer: string;
  domain: { name: string; version: string; chainId: number; verifyingContract?: string };
  types: Record<string, { name: string; type: string }[]>;
  primaryType: 'Attestation';
  /** The risk numbers type (same signer and domain). */
  riskFeatures: TypedDataSpec;
  /** The hold type (same signer and domain). */
  hold: TypedDataSpec;
  /** The wallet-bound pass type (same signer and domain). */
  walletPass: TypedDataSpec;
}

/** Error body for every non-2xx response. */
export interface ApiError {
  error: { code: string; message?: string };
}
