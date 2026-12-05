// A guided end-to-end trade against the running agents (bun run start in another terminal).
// You play the buyer and the seller: sign in to your bank on the Reclaim pages it prints, pay by UPI, and, if you
// want to see a claim, put a hold on Demo Bank's staff page; then lift it to see the seller repay the pools.
// The claim, the recovery case and the repayment need the contracts: without them the script says so and stops.
//
// Run: bun run trade

import { createInterface } from 'node:readline/promises';
import { letterMessage } from '../src/letter.js';
import { evmWallet } from '../src/keys.js';

const API = (process.env.AGENTS_API_URL ?? `http://${process.env.API_HOST ?? '127.0.0.1'}:${process.env.API_PORT ?? 4200}`).replace(/\/+$/, '');
const rl = createInterface({ input: process.stdin, output: process.stdout });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The letter is the seller's: this script signs for it with the seller's key from .env, as the seller's wallet would. */
async function sellerLetter(tradeId: string) {
  if (!process.env.SELLER_PRIVATE_KEY) return '(set SELLER_PRIVATE_KEY to read the letter)';
  const signedAt = new Date().toISOString();
  const signature = await evmWallet(process.env.SELLER_PRIVATE_KEY).signMessage(letterMessage(tradeId, signedAt));
  return call<{ letter: string }>('POST', `/recovery/${tradeId}/letter`, { signedAt, signature }).then((r) => r.letter, (err: Error) => `(no letter: ${err.message})`);
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(process.env.API_TOKEN ? { authorization: `Bearer ${process.env.API_TOKEN}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { code: string; message?: string } };
  if (!res.ok) throw new Error(`${method} ${path}: ${json.error?.code ?? res.status} ${json.error?.message ?? ''}`.trim());
  return json;
}

interface TradeView {
  buyer?: { phase: string; notes: string[] };
  seller?: { phase: string; notes: string[] };
  quotes: { ens: string; decision: string; reason: string; offers: { coverPct: number; feeBps: number; shareBps: number; startRateBps: number }[] }[];
  decision: { outcome: string; reason: string; coverPct?: number; chosen: { insurer: string; feeBps: number; shareBps: number }[] }[];
  evidence: { evidence: string; seq: number }[];
  recovery?: { phase: string; letterReady?: boolean; replyDeadline: string; rechecks?: { outcome?: string }[] };
  links: Record<string, string>;
}

const printed = new Set<string>();
function show(v: TradeView) {
  for (const n of [...(v.buyer?.notes ?? []), ...(v.seller?.notes ?? [])]) if (!printed.has(n)) printed.add(n) && console.log(`  ${n}`);
  for (const q of v.quotes) {
    const menu = q.offers
      .map((o) => `${o.coverPct}% cover: ${(o.feeBps / 100).toFixed(2)}% (start ${(o.startRateBps / 100).toFixed(2)}%) up to ${o.shareBps / 100}%`)
      .join(' | ');
    const line = q.decision === 'quote' ? `  QUOTE  ${q.ens.padEnd(24)} ${menu}\n         ${q.reason}` : `  REFUSE ${q.ens.padEnd(24)} ${q.reason}`;
    if (!printed.has(line)) printed.add(line) && console.log(line);
  }
}

async function watch(tradeId: string, done: (v: TradeView) => boolean, minutes: number) {
  const until = Date.now() + minutes * 60_000;
  while (Date.now() < until) {
    const v = await call<TradeView>('GET', `/trades/${tradeId}`);
    show(v);
    if (done(v)) return v;
    await sleep(3000);
  }
  throw new Error('timed out waiting; the trade keeps running in the agents');
}

try {
  await call('GET', '/health');
  // The seller sets the sale and the cover length; the cover level is the seller agent's rule (cheapest full cover).
  // The buyer gives only the name on their bank account.
  // From bun run market (the seller already picked the buyer and the cover length), or asked here.
  const preset = process.env.TRADE_PRESET ? (JSON.parse(process.env.TRADE_PRESET) as { amountInr: number; amountUsdc: number; coverHours: number; buyerName?: string }) : undefined;
  const amountInr = preset?.amountInr ?? Number((await rl.question('SELLER: trade amount in rupees (₹100–500 for the pilot): ')).trim());
  const amountUsdc = preset?.amountUsdc ?? Number((await rl.question('SELLER: USDC to sell for it: ')).trim());
  const hours = preset ? String(preset.coverHours) : (await rl.question('SELLER: cover length in hours (at least 1; Enter for 3): ')).trim();
  const coverHours = hours ? Number(hours) : 3;
  const buyerName = preset ? preset.buyerName : (await rl.question('BUYER: your name as on the bank account (Enter to skip): ')).trim() || undefined;

  const start = await call<{ tradeId: string; verificationUrl: string; amountInr: number; amountUsdc: number; reduced: boolean }>('POST', '/trades', {
    amountInr,
    amountUsdc,
    coverHours,
    buyerName,
  });
  if (start.reduced) console.log(`\nThe seller has no spare USDC for the premium: selling ${start.amountUsdc} USDC for ₹${start.amountInr} instead.`);
  console.log(`\nTrade ${start.tradeId}\nBUYER: open this and sign in to your SBI netbanking:\n  ${start.verificationUrl}\n`);

  let v = await watch(start.tradeId, (x) => x.buyer?.phase === 'proof_failed' || x.decision.length > 0, 30);
  if (v.buyer?.phase === 'proof_failed') throw new Error('the bank proof failed; see the notes above');
  const d = v.decision[0];
  console.log(`\nDECISION: ${d.outcome}${d.coverPct ? ` at ${d.coverPct}% cover` : ''} — ${d.reason}`);
  console.log(`Board on HashScan: quotes ${v.links.quotes}, decisions ${v.links.decisions}`);
  if (d.outcome !== 'insured') process.exit(0);

  const utr = (await rl.question(`\nBUYER: pay the seller ₹${start.amountInr} by UPI now, then type the 12-digit UTR: `)).trim();
  const bp = await call<{ verificationUrl: string }>('POST', `/trades/${start.tradeId}/buyer-payment`, { utr });
  console.log(`BUYER: sign in again to prove the payment left your account:\n  ${bp.verificationUrl}`);
  const sp = await call<{ verificationUrl: string }>('POST', `/trades/${start.tradeId}/seller-payment`, { utr });
  console.log(`SELLER: sign in to prove the payment arrived:\n  ${sp.verificationUrl}\n`);
  v = await watch(start.tradeId, (x) => x.evidence.some((e) => e.evidence === 'payment'), 40);
  console.log('\nPAYMENT matched on both sides and posted to the evidence topic.');

  const hold = (await rl.question('\nShow a claim? Put a hold naming this UTR on Demo Bank\'s staff page, then type "y" (anything else ends): ')).trim();
  if (hold.toLowerCase() === 'y') {
    const hp = await call<{ verificationUrl: string }>('POST', `/trades/${start.tradeId}/hold`, { utr });
    console.log(`SELLER: sign in to Demo Bank to prove the hold:\n  ${hp.verificationUrl}\n`);
    // The recovery case opens once the claim is paid. A proven hold whose claim waits for the contracts stops here.
    v = await watch(start.tradeId, (x) => (!!x.recovery && x.recovery.phase !== 'drafting') || x.seller?.phase === 'hold_proven', 40);
    if (!v.recovery) {
      console.log(`\nHOLD proven, but the claim waits for the contracts (see the seller notes above). Retry with POST /trades/${start.tradeId}/claim once they are set.`);
      process.exit(0);
    }
    console.log(`\nRECOVERY (${v.recovery.phase}), reply due by ${v.recovery.replyDeadline}:\n\n${await sellerLetter(start.tradeId)}`);

    const lifted = (await rl.question('\nShow the repayment? Lift the hold on Demo Bank\'s staff page, then type "y" (anything else ends): ')).trim();
    if (lifted.toLowerCase() === 'y') {
      const before = v.recovery.rechecks?.length ?? 0;
      const rc = await call<{ verificationUrl: string }>('POST', `/recovery/${start.tradeId}/recheck`);
      console.log(`SELLER: sign in to Demo Bank again so the recovery agent can see the hold lifted:\n  ${rc.verificationUrl}\n`);
      const checked = (x: TradeView) => (x.recovery?.rechecks?.length ?? 0) > before && !!x.recovery?.rechecks?.at(-1)?.outcome;
      v = await watch(start.tradeId, (x) => x.recovery?.phase === 'repaid' || checked(x), 40);
      console.log(v.recovery?.phase === 'repaid' ? '\nREPAID: the seller paid the pools back.' : `\nRE-CHECK: ${v.recovery?.rechecks?.at(-1)?.outcome}; see the agents log.`);
    }
  }
} catch (err) {
  console.error(`\n${(err as Error).message}`);
  process.exitCode = 1;
} finally {
  rl.close();
}
