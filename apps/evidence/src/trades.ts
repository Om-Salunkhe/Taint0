// Per-trade evidence: records each finished proof and runs the both-sides UPI match when it can.

import { matchPayment, reclaimLink, type Evaluation } from './attester.js';
import type { CheckId } from './checks.js';
import * as store from './store.js';
import type { TradeEvidence } from './types.js';

const SELLER_UPI: CheckId[] = ['upi_received_sbi', 'upi_received_icici', 'upi_received_kotak'];

export function recordResult(tradeId: string, check: CheckId, proofId: string, result: Evaluation) {
  const t = store.getTrade(tradeId);
  if (!t) return;
  t.results[check] = {
    proofId,
    pass: result.pass,
    attestation: result.attestation,
    match: result.match,
    ...(result.riskFeatures && { riskFeatures: result.riskFeatures }),
    ...(result.hold && { hold: result.hold }),
    ...(result.walletPass && { walletPass: result.walletPass }),
    ...(result.reclaim && { reclaim: result.reclaim }),
  };

  // The seller's bank proof decides; the buyer's own proof, when it passed, is checked against it too. A passed match
  // stands (the escrow may already have released on it).
  const buyer = t.results.upi_sent_sbi;
  const seller = SELLER_UPI.map((c) => t.results[c]).find((r) => r?.pass);
  if (seller && !t.payment?.pass) {
    const utr = seller.match.utrHash;
    const usedElsewhere = !!utr && store.allTrades().some((o) => o.tradeId !== tradeId && o.payment?.pass && o.payment.attestation.statement.utrHash === utr);
    const m = matchPayment(tradeId, t.results.pass_sbi?.match, buyer?.pass ? buyer.match : undefined, seller.match, usedElsewhere);
    // The UPI proofs the match was made from (the seller's, and the buyer's when it was used).
    const link = reclaimLink([...(seller.reclaim?.identifiers ?? []), ...(buyer?.pass ? buyer.reclaim?.identifiers ?? [] : [])]);
    t.payment = { ...m, ...(link && { reclaim: link }) };
  }
  store.saveTrade();
}

/** Public view: attestations and yes/no only, no hashes or last-4 digits. */
export function view(t: store.TradeState): TradeEvidence {
  const pass = t.results.pass_sbi;
  const hold = t.results.hold_demo;
  return {
    tradeId: t.tradeId,
    amountInr: t.amountInr,
    proofs: Object.fromEntries(
      Object.entries(t.results).map(([k, r]) => [k, { proofId: r.proofId, pass: r.pass, attestation: r.attestation, ...(r.reclaim && { reclaim: r.reclaim }) }]),
    ),
    ...(pass && {
      pass: {
        pass: pass.pass,
        ageVerified: pass.attestation.statement.ageVerified,
        salary: pass.attestation.statement.salary,
        attestation: pass.attestation,
        ...(pass.riskFeatures && { riskFeatures: pass.riskFeatures }),
        ...(pass.walletPass && { walletPass: pass.walletPass }),
        ...(pass.reclaim && { reclaim: pass.reclaim }),
      },
    }),
    ...(t.payment && { payment: { pass: t.payment.pass, rules: t.payment.rules, attestation: t.payment.attestation, ...(t.payment.reclaim && { reclaim: t.payment.reclaim }) } }),
    ...(hold && { hold: { pass: hold.pass, attestation: hold.attestation, ...(hold.hold && { hold: hold.hold }), ...(hold.reclaim && { reclaim: hold.reclaim }) } }),
  };
}
