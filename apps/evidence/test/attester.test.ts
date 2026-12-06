// Offline check of the rules and signatures with sample values (no Reclaim calls). Run: npm test
import assert from 'node:assert/strict';
import { TypedDataEncoder, getAddress, verifyTypedData } from 'ethers';
import { attesterInfo, evaluate, matchPayment, reclaimLink, signWalletPass, type VerifiedProof } from '../src/attester.js';
import { parseHoldRow } from '../src/parse.js';

const now = new Date();
const ts = Math.floor(now.getTime() / 1000);
const tradeId = 'trade-test';
const ctx = { tzTradeId: tradeId };
const proof = (extractedParameters: Record<string, string>, context: Record<string, unknown> = ctx): VerifiedProof[] => [
  { timestampS: ts, context, extractedParameters },
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const istDaysAgo = (n: number) => new Date(now.getTime() + 330 * 60_000 - n * 24 * 3600_000);
const fmt = (n: number) => {
  const d = istDaysAgo(n);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
};
const today = (() => {
  const d = istDaysAgo(0);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
})();
const failed = (e: { rules: { rule: string; pass: boolean; kind: string }[] }) =>
  e.rules.filter((r) => r.kind === 'required' && !r.pass).map((r) => r.rule);

// ---- Proof 1: pass_sbi, rows as on-screen text, newest first ----
// End-of-day balances: 11,000 → 9,000 (10 days ago) → 6,000 (5 days ago, lowest) → 91,000 (salary, 2 days ago).
const sbiRows = {
  row_1: `${fmt(2)} NEFT SALARY ACME LTD 85,000.00 Cr 91,000.00`,
  row_2: `${fmt(5)} UPI/DR/412300001111/SHOP/YESB/upi -3,000.00 6,000.00`,
  row_3: `${fmt(10)} ATM WDL 2,000.00 9,000.00`,
  row_4: `${fmt(20)} UPI/CR/412300002222/FRIEND ₹1,000.00 11,000.00`,
};
const p1 = evaluate('pass_sbi', { tradeId, amountInr: 5000, buyerName: 'Asha Rao' }, proof({
  account_number: 'XXXXXXX6789', account_holder_name: 'MRS. RAO ASHA', account_opening_date: '12 Mar 2019', ...sbiRows,
}), now);
assert.deepEqual(failed(p1), [], JSON.stringify(p1.rules));
assert.equal(p1.pass, true);
assert.equal(p1.attestation.statement.salary, true);
assert.equal(p1.attestation.statement.ageVerified, true, 'opening date 2019 proves age');
assert.notEqual(p1.attestation.statement.buyerId, '0x' + '0'.repeat(64));

// The signature recovers to the published signer, over the published domain and types.
const info = attesterInfo();
const { statement, signature } = p1.attestation;
assert.equal(verifyTypedData(info.domain, info.types, statement, signature), info.signer);
assert.equal(p1.attestation.signer, info.signer);
assert.equal(statement.expiresAt - statement.attestedAt, 1800, '30-minute expiry');
// A changed field breaks the signature.
assert.notEqual(verifyTypedData(info.domain, info.types, { ...statement, pass: false }, signature), info.signer);
assert.match(TypedDataEncoder.hash(info.domain, info.types, statement), /^0x[0-9a-f]{64}$/);

// Lowest balance 6,000 < 7,000.
const low = evaluate('pass_sbi', { tradeId, amountInr: 7000 }, proof({ account_number: 'XXXXXXX6789', account_holder_name: 'A', ...sbiRows }), now);
assert.deepEqual(failed(low), ['Lowest end-of-day balance in 14 days ≥ trade amount (₹7000)']);
assert.equal(low.attestation.statement.pass, false, 'a failed check is still signed, with pass = false');

// Option B: no opening date → still passes, ageVerified false.
const noAge = evaluate('pass_sbi', { tradeId, amountInr: 5000 }, proof({ account_number: 'XXXXXXX6789', account_holder_name: 'A', ...sbiRows }), now);
assert.equal(noAge.pass, true, JSON.stringify(noAge.rules));
assert.equal(noAge.attestation.statement.ageVerified, false);

// Wrong name, wrong trade.
const wrongName = evaluate('pass_sbi', { tradeId, amountInr: 5000, buyerName: 'Ravi Kumar' }, proof({ account_number: 'XXXXXXX6789', account_holder_name: 'ASHA RAO', ...sbiRows }), now);
assert.deepEqual(failed(wrongName), ['Holder name matches trading name']);
const otherTrade = evaluate('pass_sbi', { tradeId, amountInr: 5000 }, proof({ account_number: 'XXXXXXX6789', account_holder_name: 'A', ...sbiRows }, { tzTradeId: 'other' }), now);
assert.deepEqual(failed(otherTrade), ['Tied to this trade']);

// Stale: the proof came 2 hours after the session started.
const stale = evaluate('pass_sbi', { tradeId, amountInr: 5000 }, proof({ account_number: 'XXXXXXX6789', account_holder_name: 'A', ...sbiRows }), new Date(now.getTime() - 2 * 3600_000));
assert.deepEqual(failed(stale), ['Fresh (within 30 minutes)']);

// Account number only (the one required field): a proof, but the pass fails.
const minimal = evaluate('pass_sbi', { tradeId, amountInr: 5000 }, proof({ account_number: 'XXXXXXX6789' }), now);
assert.equal(minimal.pass, false);

// SBI's 4-column rows, "date | description | amount | balance".
const piped = evaluate('pass_sbi', { tradeId, amountInr: 5000 }, proof({
  account_number: 'XXXXXXX6789',
  account_holder_name: 'A',
  row_1: `${fmt(2)} | UPI/CR/412300009999/ACME SALARY | 85,000.00 | 91,000.00`,
  row_2: `${fmt(5)} | UPI/DR/412300001111/SHOP | 3,000.00 | 6,000.00`,
  row_3: `${fmt(20)} | ATM WDL | 2,000.00 | 9,000.00`,
}), now);
assert.equal(piped.pass, true, JSON.stringify(piped.rules));

// No Dr/Cr marker, no year: direction from consecutive balances.
const d2 = istDaysAgo(2);
const plain = evaluate('pass_sbi', { tradeId, amountInr: 5000 }, proof({
  account_number: 'XXXXXXX6789',
  account_holder_name: 'A',
  row_1: `${d2.getUTCDate()} ${MONTHS[d2.getUTCMonth()]} NEFT SALARY ACME 85,000.00 91,000.00`,
  row_2: `${fmt(5)} PAYMENT 412300001111 3,000.00 6,000.00`,
  row_3: `${fmt(10)} SOMETHING 2,000.00 9,000.00`,
  row_4: `${fmt(20)} OPENING 1,000.00 11,000.00`,
}), now);
assert.equal(plain.pass, true, JSON.stringify(plain.rules));
assert.equal(plain.attestation.statement.salary, true, 'salary credit inferred from balances');

// ---- details_sbi and age_email_sbi ----
const details = evaluate('details_sbi', { tradeId, amountInr: 5000 }, proof({ account_number: '30123456789', account_holder_name: 'ASHA RAO', oldest_statement_date: '12-Mar-2019' }), now);
assert.equal(details.pass, true, JSON.stringify(details.rules));
assert.equal(details.attestation.statement.ageVerified, true);

const ageOk = evaluate('age_email_sbi', { tradeId, amountInr: 5000 }, proof({ email_date: 'Tue, 01 Apr 2025 10:00:00 +0530', signing_domain: 'sbi.co.in' }), now);
assert.equal(ageOk.pass, true, JSON.stringify(ageOk.rules));
const ageNew = evaluate('age_email_sbi', { tradeId, amountInr: 5000 }, proof({ email_date: now.toISOString(), signing_domain: 'sbi.co.in' }), now);
assert.equal(ageNew.pass, false, 'a fresh email does not prove age');
const ageFake = evaluate('age_email_sbi', { tradeId, amountInr: 5000 }, proof({ email_date: '2025-04-01', signing_domain: 'notsbi.co.in.evil.com' }), now);
assert.equal(ageFake.pass, false, 'look-alike domain must fail');

// ---- Proof 2: UPI, both sides, then the trade-level match ----
const buyer = evaluate('upi_sent_sbi', { tradeId, amountInr: 5000, utr: '412345678901' }, proof({
  account_number: 'XXXXXXX6789',
  row_1: `${today} UPI/DR/412345678901/SELLER/SBIN/upi 5,000.00 10,000.00`,
  row_2: `${today} UPI/CR/499999999999/FRIEND/HDFC/upi 1,000.00 15,000.00`,
}), now);
assert.equal(buyer.pass, true, JSON.stringify(buyer.rules));
assert.notEqual(buyer.attestation.statement.utrHash, '0x' + '0'.repeat(64));

// Seller with no UTR given: the newest credit with the trade amount; the UTR comes from the row.
const seller = evaluate('upi_received_sbi', { tradeId, amountInr: 5000 }, proof({
  account_number: 'XXXXXXX5678',
  row_1: `${today} UPI/CR/412345678901/BUYER/SBIN/upi 5,000.00 25,000.00`,
}), now);
assert.equal(seller.pass, true, JSON.stringify(seller.rules));
assert.equal(seller.attestation.statement.utrHash, buyer.attestation.statement.utrHash, 'same UTR, same hash');

// A debit doesn't pass as the seller's credit.
const wrongWay = evaluate('upi_received_sbi', { tradeId, amountInr: 5000, utr: '412345678901' }, proof({
  account_number: 'XXXXXXX5678',
  row_1: `${today} UPI/DR/412345678901/BUYER/SBIN/upi 5,000.00 25,000.00`,
}), now);
assert.deepEqual(failed(wrongWay), ['Payment is a credit']);

// ICICI: date | mode | particulars | deposit | withdrawal | balance.
const icici = evaluate('upi_received_icici', { tradeId, amountInr: 70, utr: '412345678901' }, proof({
  account_number: 'XXXXXXXX4321',
  row_1: `${fmt(0)} | UPI | UPI/412345678901/BUYER/SBIN | 70.00 |  | 5,070.00`,
  row_2: `${fmt(1)} | UPI | UPI/499999999999/SHOP/YESB |  | 200.00 | 5,000.00`,
}), now);
assert.equal(icici.pass, true, JSON.stringify(icici.rules));

// Kotak: date | description | signed amount | balance, and the same as plain text with Cr/Dr markers.
const kotak = evaluate('upi_received_kotak', { tradeId, amountInr: 100 }, proof({
  account_number: 'XXXXXXXX9876',
  row_1: `${fmt(0)} | UPI/RAVI MEHTA/412345678901/UPI | +100.00 | 2,100.00`,
  row_2: `${fmt(1)} | UPI/SHOP/499999999999/UPI | -50.00 | 2,000.00`,
}), now);
assert.equal(kotak.pass, true, JSON.stringify(kotak.rules));
const kotakText = evaluate('upi_received_kotak', { tradeId, amountInr: 100, utr: '412345678901' }, proof({
  account_number: 'XXXXXXXX9876',
  row_1: `${fmt(0)} UPI/RAVI MEHTA/412345678901/UPI 100.00 Cr 2,100.00 Cr`,
}), now);
assert.equal(kotakText.pass, true, JSON.stringify(kotakText.rules));
const kotakDebit = evaluate('upi_received_kotak', { tradeId, amountInr: 100, utr: '412345678901' }, proof({
  account_number: 'XXXXXXXX9876',
  row_1: `${fmt(0)} | UPI/RAVI MEHTA/412345678901/UPI | -100.00 | 2,000.00`,
}), now);
assert.deepEqual(failed(kotakDebit), ['Payment is a credit'], 'a payment out is not the seller receiving it');

// Kotak as its home page shows it: no balance, money out signed "- ₹", money in unsigned; the agent adds Dr/Cr.
const kotakHome = (rows: Record<string, string>, utr?: string) =>
  evaluate('upi_received_kotak', { tradeId, amountInr: 100, ...(utr ? { utr } : {}) }, proof({ account_number: '9100000000', ...rows }), now);
const kRow = (amount: string, mark = '') => `${today} UPI/ASHA RAO/SBIN/412345678901/Payment from Ph ${amount}${mark}`;
for (const [label, rows] of Object.entries<Record<string, string>>({
  'with Cr': { row_1: kRow('₹100.00', ' Cr'), row_2: `${today} UPI/Green Grocers P/YESB/499911112222/Payme... - ₹120.00 Dr` },
  'without a marker': { row_1: kRow('₹100.00'), row_2: `${today} UPI/Metro Finance L/INDB/499933334444/Upi Tra... - ₹887.00` },
  'cut off with an ellipsis': { row_1: `${today} UPI/ASHA RAO/SBIN/412345678901/Pay... ₹100.00` },
  'with pipes': { row_1: `${today} | UPI/ASHA RAO/SBIN/412345678901/Payment from Ph | ₹100.00 | Cr` },
})) {
  const k = kotakHome(rows);
  assert.equal(k.pass, true, `${label}: ${JSON.stringify(k.rules)}`);
  assert.equal(matchPayment(tradeId, p1.match, undefined, k.match).pass, true, `${label}: the sender is the Proof 1 holder`);
}
assert.deepEqual(failed(kotakHome({ row_1: kRow('- ₹100.00', ' Dr') }, '412345678901')), ['Payment is a credit'], 'Kotak money out');
assert.deepEqual(failed(kotakHome({ row_1: kRow('₹99.00', ' Cr') })), ['Payment row found', 'UTR revealed', 'Amount equals trade amount (₹100)', 'Payment dated today or yesterday (IST)', 'Payment is a credit']);

const m = matchPayment(tradeId, p1.match, buyer.match, seller.match);
assert.equal(m.pass, true, JSON.stringify(m.rules));
assert.equal(verifyTypedData(info.domain, info.types, m.attestation.statement, m.attestation.signature), info.signer);
assert.equal(matchPayment(tradeId, p1.match, buyer.match, { ...seller.match, utrHash: '0x' + '11'.repeat(32) }).pass, false, 'different UTR');
assert.equal(matchPayment(tradeId, { accountLast4: '0000' }, buyer.match, seller.match).pass, false, 'buyer paid from another account');
assert.equal(matchPayment(tradeId, undefined, buyer.match, seller.match).pass, false, 'Proof 1 missing');

// ---- Seller's bank proof alone: the credit row must name the Proof 1 holder (MRS. RAO ASHA) ----
assert.equal(JSON.stringify(p1.match).includes('ASHA'), false, 'the holder name is kept as hashes only');
const credit = (row: string, utr = '412345678901') =>
  evaluate('upi_received_kotak', { tradeId, amountInr: 100, utr }, proof({ account_number: 'XXXXXXXX9876', row_1: `${fmt(0)} | ${row} | +100.00 | 2,100.00` }), now);
for (const row of ['UPI/ASHA RAO/412345678901/UPI', 'UPI/RAO ASHA/412345678901/Payment', 'UPI/ASHA R/412345678901/UPI', 'UPI/ASHARAO/412345678901/UPI', 'UPI/ashara/412345678901/UPI', 'UPI/MRS ASHA RAO/412345678901/UPI']) {
  const c = credit(row);
  assert.equal(c.pass, true, JSON.stringify(c.rules));
  const alone = matchPayment(tradeId, p1.match, undefined, c.match);
  assert.equal(alone.pass, true, `${row}: ${JSON.stringify(alone.rules)}`);
}
// A middle name the bank (Proof 1) doesn't show, as in Kotak's 14-letter cut: "Asha Kumari Ra".
const middle = matchPayment(tradeId, p1.match, undefined, credit('UPI/Asha Kumari Ra/SBIN/412345678901/UPI').match);
assert.equal(middle.pass, true, JSON.stringify(middle.rules));
for (const row of ['UPI/RAVI KUMAR/412345678901/UPI', 'UPI/ASHA/412345678901/UPI', 'UPI/ASHOK RAO/412345678901/UPI', 'UPI/412345678901/UPI', 'UPI/Asha Kumari/SBIN/412345678901/UPI', 'UPI/Asha Kumari R/SBIN/412345678901/UPI']) {
  const alone = matchPayment(tradeId, p1.match, undefined, credit(row).match);
  assert.deepEqual(failed(alone), ["Sender's name matches the buyer's bank account"], row);
}
const okCredit = credit('UPI/ASHA RAO/412345678901/UPI').match;
assert.deepEqual(failed(matchPayment(tradeId, p1.match, undefined, okCredit, true)), ['UTR not used by another trade']);
assert.deepEqual(failed(matchPayment(tradeId, undefined, undefined, okCredit)), ["Sender's name matches the buyer's bank account"], 'Proof 1 missing');
const solo = matchPayment(tradeId, p1.match, undefined, okCredit);
assert.equal(solo.attestation.statement.utrHash, okCredit.utrHash, 'the release records the UTR');
// With the buyer's proof, a shortened name doesn't block a payment whose accounts match.
assert.equal(matchPayment(tradeId, p1.match, buyer.match, { ...seller.match, payer: [] }).pass, true);

// ---- Risk numbers (signed with pass_sbi when the rows cover 14 days) ----
// p1: lowest balance 6,000 for ₹5,000 → multiple 1. The only recent credit is salary, which is not a burst.
// Rows on days 2, 5 and 10 → 11 quiet days of 14.
assert.ok(p1.riskFeatures, 'rows cover 14 days, so the numbers are signed');
assert.deepEqual(
  { m: p1.riskFeatures.statement.balanceMultiple, b: p1.riskFeatures.statement.burstSharePct, q: p1.riskFeatures.statement.quietDays },
  { m: 1, b: 0, q: 11 },
);
assert.equal(p1.riskFeatures.statement.buyerId, p1.attestation.statement.buyerId, 'same buyer as the pass');
assert.equal(p1.riskFeatures.statement.tradeId, tradeId);
const rf = info.riskFeatures;
assert.equal(rf.primaryType, 'RiskFeatures');
assert.equal(verifyTypedData(info.domain, rf.types, p1.riskFeatures.statement, p1.riskFeatures.signature), info.signer);
assert.notEqual(
  verifyTypedData(info.domain, rf.types, { ...p1.riskFeatures.statement, quietDays: 0 }, p1.riskFeatures.signature),
  info.signer,
  'a changed number breaks the signature',
);

// Rented-mule pattern: ₹6,000 sat for a month, then ₹50,000 arrived yesterday from someone else.
const mule = evaluate('pass_sbi', { tradeId, amountInr: 5000 }, proof({
  account_number: '30987654321',
  account_holder_name: 'A',
  row_1: `${fmt(1)} UPI/CR/412300007777/SOMEONE 50,000.00 Cr 56,000.00`,
  row_2: `${fmt(30)} UPI/CR/412300006666/FRIEND 6,000.00 Cr 6,000.00`,
}), now);
assert.equal(mule.pass, true, 'it passes the balance rule; the risk numbers show the pattern');
assert.deepEqual(
  { m: mule.riskFeatures?.statement.balanceMultiple, b: mule.riskFeatures?.statement.burstSharePct, q: mule.riskFeatures?.statement.quietDays },
  { m: 1, b: 90, q: 13 },
);

// A short read of a busy account, newest first (as YONO lists it): the verification browser copied only the rows back
// to 3 days ago. Days before the oldest row are unknown, not quiet; and of two credits today, the first listed is the
// newest, so today's balance is 10,320.81, not 8,415.81.
const short = evaluate('pass_sbi', { tradeId, amountInr: 100 }, proof({
  account_number: '30987654321',
  account_holder_name: 'A',
  row_1: `${fmt(0)} UPI/CR/412300009001/FRIEND 1,905.00 Cr 10,320.81`,
  row_2: `${fmt(0)} UPI/CR/412300009002/FRIEND 1,905.00 Cr 8,415.81`,
  row_3: `${fmt(2)} UPI/DR/412300009003/SHOP/YESB/upi -100.00 6,510.81`,
  row_4: `${fmt(2)} UPI/CR/412300009004/FRIEND 3,810.00 Cr 6,610.81`,
  row_5: `${fmt(3)} UPI/DR/412300009005/SHOP/YESB/upi -10.00 2,800.81`,
}), now);
assert.deepEqual(
  { b: short.riskFeatures?.statement.burstSharePct, q: short.riskFeatures?.statement.quietDays },
  { b: 70, q: 1 },
  'inflow is 7,620 of the 10,320.81 balance today; only day 1 of the 4 days read had no transaction',
);

// Busy account: 15 rows all inside the window → rows don't cover 14 days → no risk numbers.
const busyRows = Object.fromEntries(
  Array.from({ length: 15 }, (_, i) => [`row_${i + 1}`, `${fmt(0)} UPI/DR/4123000${String(10000 + i)}/SHOP 10.00 ${(20000 - i * 10).toFixed(2)}`]),
);
const busy = evaluate('pass_sbi', { tradeId, amountInr: 5000 }, proof({ account_number: '30987654321', account_holder_name: 'A', ...busyRows }), now);
assert.equal(busy.riskFeatures, undefined);

// ---- Proof 3: hold_demo (Demo Bank Holds table) ----
const holdUtr = '412345678901';
const held = evaluate('hold_demo', { tradeId, amountInr: 5000, utr: holdUtr }, proof({
  account_number: '40123456789',
  row_1: `HOLD-1A2B3C4D | 499999999999 | ₹2,000.00 | ${today} | Lifted`,
  row_2: `HOLD-7F3A9C21 | ${holdUtr} | ₹5,000.00 | ${today} | Active`,
}), now);
assert.deepEqual(failed(held), [], JSON.stringify(held.rules));
assert.ok(held.hold, 'a passing hold is signed for the claim');
assert.equal(held.hold.statement.amountPaise, 500000);
assert.equal(held.hold.statement.utrHash, buyer.attestation.statement.utrHash, 'same UTR hash as the payment proofs');
assert.equal(held.attestation.statement.utrHash, held.hold.statement.utrHash);
assert.match(held.hold.statement.holdRefHash, /^0x[0-9a-f]{64}$/);
assert.equal(info.hold.primaryType, 'HoldAttestation');
assert.equal(verifyTypedData(info.domain, info.hold.types, held.hold.statement, held.hold.signature), info.signer);

const lifted = evaluate('hold_demo', { tradeId, amountInr: 5000, utr: '499999999999' }, proof({
  account_number: '40123456789',
  row_1: `HOLD-1A2B3C4D | 499999999999 | ₹2,000.00 | ${today} | Lifted`,
}), now);
assert.deepEqual(failed(lifted), ['Hold is active']);
assert.equal(lifted.hold, undefined, 'a failed hold is not signed as a hold');

const otherUtr = evaluate('hold_demo', { tradeId, amountInr: 5000, utr: '400000000001' }, proof({
  account_number: '40123456789',
  row_1: `HOLD-7F3A9C21 | ${holdUtr} | ₹5,000.00 | ${today} | Active`,
}), now);
assert.ok(failed(otherUtr).includes('Hold naming the UTR found'));
const noUtr = evaluate('hold_demo', { tradeId, amountInr: 5000 }, proof({ account_number: '40123456789', row_1: `HOLD-7F3A9C21 | ${holdUtr} | ₹5,000.00 | ${today} | Active` }), now);
assert.ok(failed(noUtr).includes('UTR given'));

// Hold rows without pipes, as plain text.
const plainHold = parseHoldRow('HOLD-ab12cd34 412345678901 ₹1,250.50 03 Dec 2026 Lifted');
assert.equal(plainHold?.reference, 'HOLD-AB12CD34');
assert.equal(plainHold?.utr, '412345678901');
assert.equal(plainHold?.amount, 1250.5);
assert.equal(plainHold?.status, 'lifted');
assert.equal(plainHold?.at?.toISOString(), new Date(Date.UTC(2026, 11, 3) - 330 * 60_000).toISOString());
assert.equal(parseHoldRow('No holds'), undefined);
assert.equal(parseHoldRow('412345678901 ₹500.00 Active'), undefined, 'no reference, no hold row');

// ---- wallet-bound pass ----
const buyerWallet = '0x2256220d2dbd5cb27e452c34265d18a0a31f80d5';
const sellerWallet = '0x4a4cbed9c79a5828aa77c000440e8ac3d62ca91a';
const wp = signWalletPass('pass_sbi', buyerWallet, sellerWallet, p1.attestation);
assert.ok(wp, 'a passed pass_sbi with a wallet gets a wallet pass');
assert.equal(info.walletPass.primaryType, 'PassAttestation');
assert.equal(verifyTypedData(info.domain, info.walletPass.types, wp.statement, wp.signature), info.signer);
assert.equal(wp.statement.buyerWallet, getAddress(buyerWallet), 'wallet is checksummed');
assert.equal(wp.statement.sellerWallet, getAddress(sellerWallet), 'seller is signed too');
assert.equal(wp.statement.buyerId, p1.attestation.statement.buyerId);
assert.equal(wp.statement.expiresAt, p1.attestation.statement.expiresAt, 'expires with the proof attestation');
assert.notEqual(verifyTypedData(info.domain, info.walletPass.types, { ...wp.statement, buyerWallet: getAddress('0x' + '1'.repeat(40)) }, wp.signature), info.signer);
assert.notEqual(verifyTypedData(info.domain, info.walletPass.types, { ...wp.statement, sellerWallet: getAddress('0x' + '2'.repeat(40)) }, wp.signature), info.signer, 'seller is bound');
assert.equal(signWalletPass('pass_sbi', undefined, sellerWallet, p1.attestation), undefined, 'no wallet, no wallet pass');
assert.equal(signWalletPass('pass_sbi', buyerWallet, undefined, p1.attestation), undefined, 'no seller, no wallet pass');
assert.equal(signWalletPass('pass_sbi', buyerWallet, sellerWallet, low.attestation), undefined, 'a failed pass gets no wallet pass');
assert.equal(signWalletPass('upi_sent_sbi', buyerWallet, sellerWallet, buyer.attestation), undefined, 'only pass_sbi');
// evaluate() attaches it when the request carried both wallets.
const withWallet = evaluate('pass_sbi', { tradeId, amountInr: 5000, buyerWallet, sellerWallet }, proof({ account_number: 'XXXXXXX6789', account_holder_name: 'A', ...sbiRows }), now);
assert.equal(withWallet.walletPass?.statement.buyerWallet, getAddress(buyerWallet));
assert.equal(withWallet.walletPass?.statement.sellerWallet, getAddress(sellerWallet));
assert.equal(p1.walletPass, undefined, 'no wallet in the request, no wallet pass');

// ---- The Reclaim link: claim identifiers and their hash, beside (not inside) the signed attestation ----
const idA = '0x' + 'aa'.repeat(32);
const idB = '0x' + 'bb'.repeat(32);
const linked = evaluate('pass_sbi', { tradeId, amountInr: 5000, buyerName: 'Asha Rao' }, [
  { timestampS: ts, context: ctx, identifier: idB, extractedParameters: { account_number: 'XXXXXXX6789', account_holder_name: 'MRS. RAO ASHA', account_opening_date: '12 Mar 2019', ...sbiRows } },
  { timestampS: ts, context: ctx, identifier: idA.toUpperCase().replace('0X', '0x'), extractedParameters: {} },
], now);
assert.deepEqual(linked.reclaim?.identifiers, [idA, idB], 'sorted, lower-case');
assert.equal(linked.reclaim?.proofHash, reclaimLink([idB, idA, idA])?.proofHash, 'order and duplicates do not matter');
assert.match(linked.reclaim!.proofHash, /^0x[0-9a-f]{64}$/);
assert.deepEqual(linked.attestation.statement.tradeId, p1.attestation.statement.tradeId);
assert.equal(Object.keys(linked.attestation.statement).some((k) => /reclaim|identifier/i.test(k)), false, 'the signed attestation is unchanged');
assert.equal(p1.reclaim, undefined, 'no identifiers, no link');
assert.equal(reclaimLink([undefined, '']), undefined);

console.log('attester: all checks passed');
