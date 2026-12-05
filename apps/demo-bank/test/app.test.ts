// Offline check of Demo Bank with fastify's inject: staff create an account and put a hold; the customer sees it.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'demo-bank-test-'));
process.env.DEMO_BANK_DATA_FILE = join(dir, 'demo-bank.json');
process.env.STAFF_PASSWORD = 'staff-test-password';

const { buildApp } = await import('../src/app.js');
const app = await buildApp({ logger: false });

const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
const post = (url: string, body: Record<string, string>, cookie?: string) =>
  app.inject({
    method: 'POST',
    url,
    payload: form(body),
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) },
  });
const sid = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];

try {
  // Signed out: the account page sends you to sign in and back.
  const anon = await app.inject({ method: 'GET', url: '/account' });
  assert.equal(anon.statusCode, 302);
  assert.equal(anon.headers.location, '/login?next=%2Faccount');

  // Every page says it's a test bank.
  const login = await app.inject({ method: 'GET', url: '/login?next=/account' });
  assert.match(login.body, /not a real bank/);
  // `next` can't point off-site.
  const evil = await app.inject({ method: 'GET', url: '/login?next=//evil.example' });
  assert.match(evil.body, /name="next" value="\/account"/);

  // Staff: wrong password, then right.
  assert.equal((await post('/staff/login', { password: 'nope' })).statusCode, 401);
  const staffLogin = await post('/staff/login', { password: 'staff-test-password' });
  assert.equal(staffLogin.statusCode, 303);
  const staff = sid(staffLogin);

  // Without a staff session, staff actions redirect to sign-in.
  assert.equal((await post('/staff/accounts', { holderName: 'X', username: 'xx', password: 'x' })).statusCode, 302);

  const created = await post('/staff/accounts', { holderName: 'Ravi Kumar', username: 'ravi', password: 'ravi-password-1', opening: '10,000' }, staff);
  assert.equal(created.statusCode, 200, created.body);
  const accountNumber = created.body.match(/Created account (\d{11})/)?.[1];
  assert.ok(accountNumber, 'an 11-digit account number is generated');
  assert.equal((await post('/staff/accounts', { holderName: 'Dup', username: 'ravi', password: 'another-pass' }, staff)).statusCode, 400);

  const staffPage = await app.inject({ method: 'GET', url: '/staff', headers: { cookie: staff } });
  const accountId = staffPage.body.match(/name="accountId" value="([0-9a-f-]{36})"/)?.[1];
  assert.ok(accountId);

  // Customer signs in and sees the account, no holds yet.
  assert.equal((await post('/login', { username: 'ravi', password: 'wrong', next: '/account' })).statusCode, 401);
  const custLogin = await post('/login', { username: 'Ravi', password: 'ravi-password-1', next: '/account' });
  assert.equal(custLogin.statusCode, 303);
  assert.equal(custLogin.headers.location, '/account');
  const cust = sid(custLogin);
  let account = await app.inject({ method: 'GET', url: '/account', headers: { cookie: cust } });
  assert.equal(account.statusCode, 200);
  assert.ok(account.body.includes(accountNumber!));
  assert.ok(account.body.includes('₹10,000.00'));
  assert.ok(account.body.includes('No holds'));

  // Staff put a hold naming the UTR; bad UTR refused.
  assert.equal((await post('/staff/holds', { accountId: accountId!, utr: '1234', amount: '500' }, staff)).statusCode, 400);
  const held = await post('/staff/holds', { accountId: accountId!, utr: '412345678901', amount: '500' }, staff);
  assert.equal(held.statusCode, 200, held.body);
  const reference = held.body.match(/Hold (HOLD-[0-9A-F]{8}) placed/)?.[1];
  assert.ok(reference);

  account = await app.inject({ method: 'GET', url: '/account', headers: { cookie: cust } });
  const row = account.body.match(new RegExp(`<tr><td>${reference}</td>.*?</tr>`))?.[0] ?? '';
  assert.match(row, /412345678901/);
  assert.match(row, /₹500\.00/);
  assert.match(row, /Active/);
  assert.match(row, /\d{2} [A-Z][a-z]{2} \d{4}/);

  // Lift it: the row stays, marked Lifted.
  assert.equal((await post(`/staff/holds/${reference}/lift`, {}, staff)).statusCode, 200);
  assert.equal((await post(`/staff/holds/${reference}/lift`, {}, staff)).statusCode, 400, 'already lifted');
  account = await app.inject({ method: 'GET', url: '/account', headers: { cookie: cust } });
  assert.match(account.body.match(new RegExp(`<tr><td>${reference}</td>.*?</tr>`))?.[0] ?? '', /Lifted/);

  // Transactions: a debit beyond the balance is refused.
  assert.equal((await post('/staff/transactions', { accountId: accountId!, direction: 'debit', amount: '999999', description: 'x' }, staff)).statusCode, 400);
  assert.equal((await post('/staff/transactions', { accountId: accountId!, direction: 'credit', amount: '250', description: 'UPI/CR/499999999999/FRIEND' }, staff)).statusCode, 200);

  console.log('demo-bank: all checks passed');
} finally {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
}
