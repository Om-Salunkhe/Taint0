// Display pricing for the order form. Pure functions, no React and no numbers
// of their own: every figure comes from the `CoverPricing` the API serves
// (GET /api/trade-config), so the agents can change it without a frontend edit.
//
// These are indicative figures. The insurers still quote the real trade once a
// buyer's bank proof is in (apps/agents/src/pricing.ts); the trade room shows
// that quote, not these.

import type {
  CoverPricing,
  CoverWindowOption,
  PremiumSource,
  TradeBuilderConfig,
  TradeTokenSymbol,
  UnderwriterChoice,
  UnderwriterTier,
} from "@taintzero/types";

/** The agent's ₹ rate for a token, as served in the trade config. */
export function tokenRate(
  tokens: TradeBuilderConfig["tokens"],
  symbol: TradeTokenSymbol,
): number {
  return tokens.find((t) => t.id === symbol)?.rateInr ?? 0;
}

export function underwriterTier(
  pricing: CoverPricing,
  id: UnderwriterChoice,
): UnderwriterTier | undefined {
  return pricing.underwriterTiers.find((t) => t.id === id);
}

export interface SellQuote {
  premiumPct: number;
  premiumCrypto: number;
  /** What the buyer receives (before their cover-window lock). */
  soldCrypto: number;
  /** Everything that leaves the seller's wallet. */
  walletDebitCrypto: number;
  receiveInr: number;
  buyerLockCrypto: { min: number; max: number };
}

export function quoteSell(
  pricing: CoverPricing,
  rate: number,
  input: {
    cryptoAmount: number;
    coverWindow: CoverWindowOption;
    underwriter: UnderwriterChoice;
    premiumSource: PremiumSource;
  },
): SellQuote {
  const amount = Math.max(0, input.cryptoAmount || 0);
  const premiumPct = pricing.coverWindowPremiumPct[input.coverWindow] ?? 0;
  const premiumCrypto = round2((amount * premiumPct) / 100);
  const soldCrypto =
    input.premiumSource === "deduct" ? round2(amount - premiumCrypto) : amount;
  const walletDebitCrypto =
    input.premiumSource === "deduct" ? amount : round2(amount + premiumCrypto);
  const lock = underwriterTier(pricing, input.underwriter)?.buyerLockPct ?? {
    min: 0,
    max: 0,
  };

  return {
    premiumPct,
    premiumCrypto,
    soldCrypto,
    walletDebitCrypto,
    receiveInr: Math.round(soldCrypto * rate),
    buyerLockCrypto: {
      min: round2((soldCrypto * lock.min) / 100),
      max: round2((soldCrypto * lock.max) / 100),
    },
  };
}

export function fiatToCrypto(rate: number, inr: number): number {
  return rate > 0 ? round2((inr || 0) / rate) : 0;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
