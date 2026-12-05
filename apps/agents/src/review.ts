// The buyer's standing, from the BuyerLock verdicts of the buyer's earlier trades. A freeze alone is not proof of fraud:
// a buyer whose earlier claim ended `Returned` (cleared, or not proven in time) may trade again, priced higher; a
// `Forfeited` verdict or a review still open keeps the buyer out. A claim with no verdict at all (a policy without a
// lock) keeps the old rule and refuses. The buyer ID is private: it never leaves the agents' own store.

import { ContractsNotReady, type Chain, type ReviewState } from './chain.js';
import type { Store } from './store.js';

export type Standing = { ok: true; cleared: number } | { ok: false; reason: string };

/** Checks every earlier insured trade of this buyer. Fails closed: if a verdict can't be read, the buyer is refused. */
export async function buyerStanding(store: Store, chain: Pick<Chain, 'reviewOf'>, buyerId: string): Promise<Standing> {
  let cleared = 0;
  for (const t of store.tradesOfBuyer(buyerId)) {
    let state: ReviewState;
    try {
      state = (await chain.reviewOf(t.tradeId)).state;
    } catch (err) {
      if (!(err instanceof ContractsNotReady) && !t.claimed) continue;
      return { ok: false, reason: t.claimed ? 'A claim was paid on this buyer before' : "Can't read an earlier trade's review" };
    }
    if (state === 'Forfeited') return { ok: false, reason: 'Fraud was confirmed on an earlier trade' };
    if (state === 'Pending') return { ok: false, reason: "An earlier trade's review is still open" };
    if (state === 'Returned') cleared += 1;
    else if (t.claimed) return { ok: false, reason: 'A claim was paid on this buyer before' };
  }
  return { ok: true, cleared };
}
