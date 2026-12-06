// The seller's market view, then the live trade. It shows the buyers on offer, each with what each insurer would charge
// and how much of the buyer's USDC it would lock. Devang's row comes from his real bank proof tonight (the agents'
// signed risk numbers); the two sample rows have no bank proof and can't be picked: they show how the insurers price a
// riskier buyer and a rented-mule pattern. Fees are the formula's starting rates on live pool use; the trade that
// follows gets live quotes from the insurers.
//
// Run: bun run market   (agents running; then it continues as bun run trade)

import { createInterface } from 'node:readline/promises';
import { INSURERS, loadFileConfig, type GroupKey } from '../src/config.js';
import { excessLoss, pdStart, startingRateBps } from '../src/pricing.js';

const API = (process.env.AGENTS_API_URL ?? `http://${process.env.API_HOST ?? '127.0.0.1'}:${process.env.API_PORT ?? 4200}`).replace(/\/+$/, '');
const auth: Record<string, string> = process.env.API_TOKEN ? { authorization: `Bearer ${process.env.API_TOKEN}` } : {};
const get = async <T>(path: string) => (await (await fetch(`${API}${path}`, { headers: auth })).json()) as T;
const cfg = loadFileConfig();
const pct = (bps: number) => `${(bps / 100).toFixed(2)}%`;

interface Buyer {
  name: string;
  pricePerUsdc: number;
  group: GroupKey;
  basis: string;
  live: boolean;
}

/** The newest buyer whose bank proof the insurers saw: its risk group, as they classified it. */
async function provenBuyer(): Promise<Buyer | undefined> {
  const { seller } = await get<{ seller: { tradeId: string }[] }>('/trades');
  for (const s of seller) {
    const v = await get<{ quotes: { group: GroupKey }[]; request: { signals: { salary: boolean; risk?: { balanceMultiple: number; burstSharePct: number; quietDays: number } } }[] }>(`/trades/${s.tradeId}`);
    const q = v.quotes[0];
    const sig = v.request[0]?.signals;
    if (!q || !sig) continue;
    const r = sig.risk;
    return {
      name: 'Devang Gandhi',
      pricePerUsdc: 100,
      group: q.group,
      basis: `bank proof: ${sig.salary ? 'salary' : 'no salary'}${r ? `, balance ${r.balanceMultiple}× trade, ${r.burstSharePct}% recent inflow, ${r.quietDays} quiet days` : ''}`,
      live: true,
    };
  }
  return undefined;
}

const devang = await provenBuyer();
if (!devang) throw new Error('No proven buyer yet: run bun run trade once, or prove the buyer first.');
const buyers: Buyer[] = [
  devang,
  { name: 'Sample buyer: thin account', pricePerUsdc: 103, group: 'C', basis: 'sample: lowest balance 1–2× trade, no salary', live: false },
  { name: 'Sample buyer: rented-mule pattern', pricePerUsdc: 108, group: 'D', basis: 'sample: 90% of balance arrived after 11 quiet days', live: false },
];

// Live pool use per insurer, from the agents.
const { insurers } = await get<{ insurers: { key: string; pool: { utilization?: number } }[] }>('/agents');
const use = Object.fromEntries(insurers.map((i) => [i.key, i.pool.utilization ?? 0]));
const coverSeconds = 3 * 3600;

console.log(`\nSELLER (Om Salunkhe): selling 1 USDC. Buyers on offer, priced by the three insurers:\n`);
buyers.forEach((b, n) => {
  const lock = cfg.pricing.lockBpsByGroup[b.group];
  console.log(`  ${n + 1}. ${b.name}  ₹${b.pricePerUsdc.toFixed(2)} per USDC  risk group ${b.group} (${cfg.pricing.groups[b.group].label})${b.live ? '' : '  [sample]'}`);
  console.log(`     ${b.basis}`);
  const offers: number[] = [];
  for (const k of INSURERS) {
    const p = cfg.insurers[k];
    if (!p.groups.includes(b.group)) {
      console.log(`     ${p.name.padEnd(9)} won't cover group ${b.group}`);
      continue;
    }
    if (b.group === 'D') {
      console.log(`     ${p.name.padEnd(9)} refuses: the fraud check confirms the rented-mule pattern`);
      continue;
    }
    const tiers = p.tiersByGroup[b.group] ?? [];
    const coverPct = tiers.includes(100) ? 100 : tiers[0]!;
    const bps = startingRateBps({
      pd: pdStart(b.group, p, cfg.pricing),
      lgd: cfg.pricing.lgd,
      rCap: p.rCap,
      utilization: use[k] ?? 0,
      marginBps: p.marginBps,
      coverPct,
      excessLoss: excessLoss(cfg.pricing.excessHoldChance, cfg.pricing),
      coverSeconds,
      durationBaseDays: cfg.pricing.durationBaseDays,
      lockBps: lock,
    });
    const fee = Math.max(cfg.pricing.feeFloorBps, Math.round(bps));
    offers.push(fee);
    console.log(`     ${p.name.padEnd(9)} ${coverPct}% cover for ${pct(fee)} premium, ${pct(lock)} of the buyer's USDC locked`);
  }
  if (offers.length) {
    const best = Math.min(...offers);
    console.log(`     → best: ${pct(best)} premium (₹${((b.pricePerUsdc * best) / 10_000).toFixed(2)}), buyer receives ${(1 - lock / 10_000).toFixed(2)} USDC now, ${(lock / 10_000).toFixed(2)} after the cover period`);
  } else {
    console.log('     → no insurer covers this buyer: the seller should not trade with them');
  }
  console.log('');
});

const rl = createInterface({ input: process.stdin, output: process.stdout });
let pick = '';
while (pick !== '1') {
  pick = (await rl.question('SELLER: pick a buyer (1–3): ')).trim();
  if (pick === '2' || pick === '3') console.log('  That is a sample buyer with no bank proof: it shows pricing only. Pick 1 to trade live.');
}
const hours = (await rl.question('SELLER: cover length in hours (at least 1; Enter for 3): ')).trim();
rl.close();

process.env.TRADE_PRESET = JSON.stringify({ amountInr: devang.pricePerUsdc, amountUsdc: 1, coverHours: hours ? Number(hours) : 3, buyerName: devang.name });
console.log(`\nStarting the live trade with ${devang.name}: ₹${devang.pricePerUsdc} for 1 USDC. The insurers now quote live.\n`);
await import('./run-trade.js');
