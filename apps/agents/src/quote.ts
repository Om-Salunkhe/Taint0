// The EIP-712 `Quote` each insurer signs with its own key: one signature over the whole menu of cover levels it
// offers for a trade. PolicyManager.createPolicy checks these signatures; the seller's agent checks them before it
// chooses. The type matches PolicyManager's QUOTE_TYPEHASH (contracts v2): the seller and the trade's rupee amount are
// signed, so nobody else can use the quote and `claim` can convert a hold's paise to USDC.

import { TypedDataEncoder, verifyTypedData, type Wallet } from 'ethers';

export const QUOTE_TYPES = {
  Quote: [
    { name: 'tradeId', type: 'string' },
    { name: 'insurer', type: 'address' },
    { name: 'seller', type: 'address' },
    { name: 'tradeMicroUsdc', type: 'uint64' },
    { name: 'tradePaise', type: 'uint64' },
    { name: 'expiresAt', type: 'uint64' },
    { name: 'offers', type: 'Offer[]' },
  ],
  Offer: [
    { name: 'coverPct', type: 'uint16' },
    { name: 'feeBps', type: 'uint32' },
    { name: 'shareBps', type: 'uint32' },
    { name: 'startRateBps', type: 'uint32' },
  { name: 'lockBps', type: 'uint16' },
  ],
};

export interface OfferStatement {
  /** Cover as percent of the trade amount. */
  coverPct: number;
  /** Fee in basis points of the trade amount, for the whole cover at this level. */
  feeBps: number;
  /** Largest share of this level's cover the insurer takes. */
  shareBps: number;
  startRateBps: number;
  /** Part of the trade USDC kept back from the buyer at release, in basis points. */
  lockBps: number;
}

export interface QuoteStatement {
  tradeId: string;
  /** The insurer's EVM address (its Hedera account's ECDSA alias). */
  insurer: string;
  /** The seller's EVM address: only this seller can use the quote. */
  seller: string;
  tradeMicroUsdc: string;
  /** The trade amount in paise, as in the request. */
  tradePaise: string;
  expiresAt: number;
  offers: OfferStatement[];
}

export interface QuoteDomain {
  name: string;
  version: string;
  chainId: number;
  verifyingContract?: string;
}

/** Bound to PolicyManager once its address is set; until then, to the chain only. */
export const quoteDomain = (chainId: number, policyManager?: string): QuoteDomain => ({
  name: 'TaintZero Quote',
  version: '1',
  chainId,
  ...(policyManager ? { verifyingContract: policyManager } : {}),
});

export const signQuote = (wallet: Pick<Wallet, 'signTypedData'>, domain: QuoteDomain, q: QuoteStatement) =>
  wallet.signTypedData(domain, QUOTE_TYPES, q);

export const quoteSigner = (domain: QuoteDomain, q: QuoteStatement, signature: string) => verifyTypedData(domain, QUOTE_TYPES, q, signature);

export const quoteHash = (domain: QuoteDomain, q: QuoteStatement) => TypedDataEncoder.hash(domain, QUOTE_TYPES, q);
