// The agents' local checks of statements signed by the real evidence service code.
import assert from 'node:assert/strict';
import { attesterInfo } from '../../evidence/src/attester.js';
import { verifyHold, verifyPass, verifyPayment, verifyRisk } from '../src/evidence.js';
import { ROWS, signedTrade, withPaymentAndHold } from './helpers.js';

const info = attesterInfo();
const t = withPaymentAndHold(signedTrade('tz-ev1', 500, ROWS.salaried), '412345678901');

const pass = verifyPass(info, 'tz-ev1', t.pass!.attestation);
assert.equal(pass.ok, true);
assert.deepEqual(verifyPass(info, 'tz-other', t.pass!.attestation), { ok: false, reason: 'proof is for another trade' });
assert.deepEqual(verifyPass(info, 'tz-ev1', undefined), { ok: false, reason: 'no bank proof yet' });
// A tampered statement no longer recovers to the attester.
const tampered = { ...t.pass!.attestation, statement: { ...t.pass!.attestation.statement, salary: false } };
assert.deepEqual(verifyPass(info, 'tz-ev1', tampered), { ok: false, reason: 'signed by an unknown key' });
// Expired.
assert.deepEqual(verifyPass(info, 'tz-ev1', t.pass!.attestation, t.pass!.attestation.statement.expiresAt + 1), { ok: false, reason: 'bank proof expired' });
// A failed pass is still signed, but not accepted.
const low = signedTrade('tz-ev2', 50_000, ROWS.salaried);
assert.deepEqual(verifyPass(info, 'tz-ev2', low.pass!.attestation), { ok: false, reason: 'bank proof did not pass' });
// A different signer (the agents pinned another attester key).
assert.equal(verifyPass({ ...info, signer: '0x0000000000000000000000000000000000000001' }, 'tz-ev1', t.pass!.attestation).ok, false);

// Risk numbers: same trade, same buyer.
assert.equal(verifyRisk(info, 'tz-ev1', t.pass!.attestation, t.pass!.riskFeatures).ok, true);
const other = signedTrade('tz-ev1', 500, ROWS.salaried, '39999999999');
assert.deepEqual(verifyRisk(info, 'tz-ev1', t.pass!.attestation, other.pass!.riskFeatures), { ok: false, reason: 'risk numbers are for another account' });
assert.deepEqual(verifyRisk(info, 'tz-ev1', t.pass!.attestation, undefined), { ok: true, value: undefined });

// Payment match and hold naming the same UTR.
const payment = verifyPayment(info, 'tz-ev1', t.payment!.attestation);
assert.equal(payment.ok, true, JSON.stringify(payment));
const utrHash = (payment as { ok: true; value: { statement: { utrHash: string } } }).value.statement.utrHash;
assert.equal(verifyHold(info, 'tz-ev1', t.hold!.hold, utrHash).ok, true);
assert.deepEqual(verifyHold(info, 'tz-ev1', t.hold!.hold, `0x${'00'.repeat(32)}`), { ok: false, reason: "hold doesn't name this trade's UTR" });
assert.deepEqual(verifyPayment(info, 'tz-ev1', t.pass!.attestation), { ok: false, reason: 'wrong check (pass_sbi)' });

console.log('evidence checks: all checks passed');
