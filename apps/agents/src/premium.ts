// The premium comes from the seller's spare USDC. When there isn't enough, it comes out of the amount being sold, at the
// same rupee rate. This runs before the buyer's bank proof, which fixes the trade's rupee amount for good.

export interface SaleFit {
  amountMicro: bigint;
  amountPaise: bigint;
  /** True when the amount was cut to leave room for the premium. */
  reduced: boolean;
}

/**
 * Keeps the requested sale when the balance also covers the highest premium the seller would pay (`maxFeeBps` of the
 * trade); otherwise the largest sale whose amount plus that premium fits. Unused premium room stays with the seller.
 */
export function fitSale(a: { balanceMicro: bigint; amountMicro: bigint; amountPaise: bigint; maxFeeBps: number }): SaleFit {
  const withPremium = (a.amountMicro * BigInt(10_000 + a.maxFeeBps)) / 10_000n;
  if (a.balanceMicro >= withPremium) return { amountMicro: a.amountMicro, amountPaise: a.amountPaise, reduced: false };
  const amountMicro = (a.balanceMicro * 10_000n) / BigInt(10_000 + a.maxFeeBps);
  const amountPaise = a.amountMicro > 0n ? (a.amountPaise * amountMicro) / a.amountMicro : 0n;
  if (amountMicro <= 0n || amountPaise <= 0n) throw new Error("the seller has no USDC to sell once the premium is set aside");
  return { amountMicro, amountPaise, reduced: true };
}
