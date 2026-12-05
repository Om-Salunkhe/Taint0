// The pricing maths, checked against the worked example in the "Taint Zero: agent plan" doc.
import assert from 'node:assert/strict';
import { loadFileConfig, type InsurerKey } from '../src/config.js';
import {
  band,
  capacityShareBps,
  checkFee,
  classify,
  coverMicro,
  excessLoss,
  inrToMicro,
  learnedPd,
  pdStart,
  startingRateBps,
  utilization,
} from '../src/pricing.js';

const c = loadFileConfig();
const p = c.pricing;

// ---- risk groups ----
assert.equal(classify({ salary: true, ageVerified: false }, p), 'A', 'salary, no risk numbers');
assert.equal(classify({ salary: false, ageVerified: false }, p), 'B', 'no salary, no risk numbers: only A/B can be told apart');
assert.equal(classify({ salary: true, ageVerified: false, risk: { balanceMultiple: 1, burstSharePct: 0, quietDays: 11 } }, p), 'A');
assert.equal(classify({ salary: false, ageVerified: false, risk: { balanceMultiple: 2, burstSharePct: 10, quietDays: 3 } }, p), 'B');
assert.equal(classify({ salary: false, ageVerified: false, risk: { balanceMultiple: 1, burstSharePct: 10, quietDays: 3 } }, p), 'C');
assert.equal(classify({ salary: false, ageVerified: true, risk: { balanceMultiple: 1, burstSharePct: 90, quietDays: 13 } }, p), 'D', 'rented-mule pattern');
assert.equal(classify({ salary: true, ageVerified: false, risk: { balanceMultiple: 5, burstSharePct: 60, quietDays: 12 } }, p), 'D', 'a non-salary burst after quiet days, even with salary');
assert.equal(classify({ salary: false, ageVerified: false, risk: { balanceMultiple: 5, burstSharePct: 60, quietDays: 2 } }, p), 'C', 'burst on a busy account');

// ---- starting rates: the worked example (20% of each pool in use, LGD 50%) ----
const rate = (k: InsurerKey, g: 'A' | 'B' | 'C' | 'D') => {
  const persona = c.insurers[k];
  return startingRateBps({ pd: pdStart(g, persona, p), lgd: p.lgd, rCap: persona.rCap, utilization: 0.2, marginBps: persona.marginBps });
};
assert.equal(rate('sentinel', 'A'), 38);
assert.equal(rate('vanguard', 'A'), 44);
assert.equal(rate('alpha', 'A'), 23);
assert.equal(rate('vanguard', 'B'), 99);
assert.equal(rate('alpha', 'B'), 67);
assert.equal(rate('vanguard', 'C'), 224);
assert.equal(rate('alpha', 'C'), 167);
assert.equal(rate('alpha', 'D'), 1007);
assert.deepEqual(band(1007, 30), { lo: 704.9, hi: 1309.1 });

// ---- cover levels: 80%, 100%, 150% (the extra 50% pays only for money held beyond the trade) ----
const ex = excessLoss(p.excessHoldChance, p);
assert.ok(Math.abs(ex - 0.15) < 1e-12, 'the agreed 15%: 60% of holds go beyond the trade × a quarter of that never comes back');
const tier = (k: InsurerKey, g: 'A' | 'B' | 'C' | 'D', coverPct: number, excess = ex) => {
  const persona = c.insurers[k];
  return startingRateBps({ pd: pdStart(g, persona, p), lgd: p.lgd, rCap: persona.rCap, utilization: 0.2, marginBps: persona.marginBps, coverPct, excessLoss: excess });
};
assert.deepEqual([80, 100, 150].map((t) => tier('sentinel', 'A', t)), [32.4, 38, 45]);
assert.deepEqual([80, 100, 150].map((t) => tier('vanguard', 'B', t)), [83.2, 99, 112.25]);
assert.equal(tier('sentinel', 'A', 150, 0.5), 52, 'worst case (none of the extra ever comes back): still under 1.5 × 0.38%');
assert.equal(tier('sentinel', 'A', 100, 0.5), 38, 'the excess figure only touches cover above 100%');
assert.equal(coverMicro(5_600_000n, 150), 8_400_000n);
assert.equal(coverMicro(5_600_000n, 80), 4_480_000n);
// Learning the excess-hold chance: one claim where the bank held more than the trade raises it.
assert.ok(learnedPd(p.excessHoldChance, 1, 1, p.priorWeight) > p.excessHoldChance);
assert.ok(learnedPd(p.excessHoldChance, 1, 0, p.priorWeight) < p.excessHoldChance);

// ---- learning: Alpha's first group B policy pays out ----
const alphaB = pdStart('B', c.insurers.alpha, p);
assert.ok(Math.abs(alphaB - 0.012) < 1e-12);
const after = learnedPd(alphaB, 1, 1, p.priorWeight);
assert.ok(Math.abs(after - 0.059047619) < 1e-6, `PD after one claim ${after}`);
const newRate = startingRateBps({ pd: after, lgd: p.lgd, rCap: c.insurers.alpha.rCap, utilization: 0.2, marginBps: c.insurers.alpha.marginBps });
assert.ok(newRate > 295 && newRate < 305, `rate after one claim ${newRate}`);
assert.equal(learnedPd(0.01, 0, 0, 20), 0.01, 'no record yet: the starting PD');
assert.ok(learnedPd(0.01, 100, 0, 20) < 0.01, 'quiet policies lower PD');

// ---- code's checks on the model's fee ----
assert.deepEqual(checkFee(40, 38, 10, p), { ok: true, feeBps: 40, clamped: false });
assert.deepEqual(checkFee(100, 38, 10, p), { ok: true, feeBps: 42, clamped: true }, 'clamped to the top of the band');
assert.deepEqual(checkFee(1, 38, 10, p), { ok: true, feeBps: 34, clamped: true }, 'clamped to the bottom of the band');
assert.deepEqual(checkFee(5, 6, 10, p), { ok: true, feeBps: p.feeFloorBps, clamped: true }, 'raised to the 0.1% floor');
const capped = checkFee(1200, 1007, 30, p);
assert.equal(capped.ok, false, 'above the 10% cap is a refusal');
assert.deepEqual(checkFee(800, 1007, 30, p), { ok: true, feeBps: 800, clamped: false }, 'inside the band and under the cap');

// ---- pool capacity ----
const usdc = (n: number) => BigInt(Math.round(n * 1e6));
// 100 USDC pool, 20 promised, 60% stop line → 40 USDC room; a 5.6 USDC trade fits whole.
assert.equal(capacityShareBps({ amountMicro: usdc(5.6), perTradeLimitMicro: usdc(1000), balanceMicro: usdc(100), reservedMicro: usdc(20), stopLinePct: 60 }), 10_000);
// 100 USDC trade: 40% of it.
assert.equal(capacityShareBps({ amountMicro: usdc(100), perTradeLimitMicro: usdc(1000), balanceMicro: usdc(100), reservedMicro: usdc(20), stopLinePct: 60 }), 4000);
// Per-trade limit binds first.
assert.equal(capacityShareBps({ amountMicro: usdc(100), perTradeLimitMicro: usdc(10), balanceMicro: usdc(100), reservedMicro: 0n, stopLinePct: 60 }), 1000);
// Past the stop line: nothing.
assert.equal(capacityShareBps({ amountMicro: usdc(5), perTradeLimitMicro: usdc(10), balanceMicro: usdc(100), reservedMicro: usdc(70), stopLinePct: 60 }), 0);
assert.equal(utilization(usdc(100), usdc(20)), 0.2);
assert.equal(utilization(0n, 0n), 1, 'an empty pool counts as full');
// ₹200,000 at a trade's own rate (₹500 = 5.6 USDC).
assert.equal(inrToMicro(200_000, usdc(5.6), 50_000n), usdc(2240));

console.log('pricing: all checks passed');
