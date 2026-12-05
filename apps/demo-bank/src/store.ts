// Demo Bank's data: accounts, transactions and holds, in one JSON file. Nothing is seeded: staff create everything.

import { randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { env } from './env.js';

export interface Account {
  id: string;
  accountNumber: string;
  holderName: string;
  username: string;
  passwordHash: string;
  salt: string;
  balancePaise: number;
  createdAt: string;
}

export interface Txn {
  id: string;
  accountId: string;
  at: string;
  description: string;
  amountPaise: number;
  direction: 'credit' | 'debit';
  balanceAfterPaise: number;
}

export interface Hold {
  reference: string;
  accountId: string;
  utr: string;
  amountPaise: number;
  placedAt: string;
  status: 'active' | 'lifted';
  liftedAt?: string;
}

interface Data {
  accounts: Account[];
  transactions: Txn[];
  holds: Hold[];
}

function load(): Data {
  try {
    return JSON.parse(readFileSync(env.dataFile, 'utf8'));
  } catch {
    return { accounts: [], transactions: [], holds: [] };
  }
}

const data = load();

function save() {
  mkdirSync(dirname(env.dataFile), { recursive: true });
  writeFileSync(env.dataFile, JSON.stringify(data, null, 1));
}

const hash = (password: string, salt: string) => scryptSync(password, salt, 32).toString('hex');

export const accounts = () => data.accounts;
export const getAccount = (id: string) => data.accounts.find((a) => a.id === id);
export const transactionsOf = (accountId: string) =>
  data.transactions.filter((t) => t.accountId === accountId).sort((a, b) => b.at.localeCompare(a.at));
export const holdsOf = (accountId: string) =>
  data.holds.filter((h) => h.accountId === accountId).sort((a, b) => b.placedAt.localeCompare(a.placedAt));
export const activeHoldPaise = (accountId: string) =>
  holdsOf(accountId).filter((h) => h.status === 'active').reduce((s, h) => s + h.amountPaise, 0);

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export function createAccount(input: { holderName: string; username: string; password: string; openingPaise: number }): Result<Account> {
  const holderName = input.holderName.trim();
  const username = input.username.trim().toLowerCase();
  if (!holderName || holderName.length > 80) return { ok: false, error: 'Holder name is required (80 characters at most).' };
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) return { ok: false, error: 'Username: 3–32 letters, digits, dot, dash or underscore.' };
  if (input.password.length < 8) return { ok: false, error: 'Password: at least 8 characters.' };
  if (data.accounts.some((a) => a.username === username)) return { ok: false, error: 'That username is taken.' };
  if (!Number.isInteger(input.openingPaise) || input.openingPaise < 0) return { ok: false, error: 'Opening balance must be zero or more.' };

  let accountNumber: string;
  do accountNumber = String(randomInt(10_000_000_000, 99_999_999_999));
  while (data.accounts.some((a) => a.accountNumber === accountNumber));

  const salt = randomBytes(16).toString('hex');
  const account: Account = {
    id: randomUUID(),
    accountNumber,
    holderName,
    username,
    salt,
    passwordHash: hash(input.password, salt),
    balancePaise: 0,
    createdAt: new Date().toISOString(),
  };
  data.accounts.push(account);
  if (input.openingPaise > 0) addTransaction(account.id, 'credit', input.openingPaise, 'Opening deposit');
  save();
  return { ok: true, value: account };
}

export function verifyLogin(username: string, password: string): Account | undefined {
  const a = data.accounts.find((x) => x.username === username.trim().toLowerCase());
  if (!a) {
    hash(password, 'no-such-user'); // Same work either way.
    return undefined;
  }
  const given = Buffer.from(hash(password, a.salt), 'hex');
  const stored = Buffer.from(a.passwordHash, 'hex');
  return given.length === stored.length && timingSafeEqual(given, stored) ? a : undefined;
}

export function addTransaction(accountId: string, direction: 'credit' | 'debit', amountPaise: number, description: string): Result<Txn> {
  const a = getAccount(accountId);
  if (!a) return { ok: false, error: 'No such account.' };
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) return { ok: false, error: 'Amount must be more than zero.' };
  const text = description.trim().slice(0, 120);
  if (!text) return { ok: false, error: 'Description is required.' };
  if (direction === 'debit' && a.balancePaise - amountPaise < 0) return { ok: false, error: 'Not enough balance.' };
  a.balancePaise += direction === 'credit' ? amountPaise : -amountPaise;
  const t: Txn = {
    id: randomUUID(),
    accountId,
    at: new Date().toISOString(),
    description: text,
    amountPaise,
    direction,
    balanceAfterPaise: a.balancePaise,
  };
  data.transactions.push(t);
  save();
  return { ok: true, value: t };
}

export function placeHold(accountId: string, utr: string, amountPaise: number): Result<Hold> {
  if (!getAccount(accountId)) return { ok: false, error: 'No such account.' };
  const u = utr.replace(/\s/g, '');
  if (!/^\d{12}$/.test(u)) return { ok: false, error: 'UTR must be the 12-digit UPI reference.' };
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) return { ok: false, error: 'Amount must be more than zero.' };
  let reference: string;
  do reference = `HOLD-${randomBytes(4).toString('hex').toUpperCase()}`;
  while (data.holds.some((h) => h.reference === reference));
  const h: Hold = { reference, accountId, utr: u, amountPaise, placedAt: new Date().toISOString(), status: 'active' };
  data.holds.push(h);
  save();
  return { ok: true, value: h };
}

export function liftHold(reference: string): Result<Hold> {
  const h = data.holds.find((x) => x.reference === reference);
  if (!h) return { ok: false, error: 'No such hold.' };
  if (h.status === 'lifted') return { ok: false, error: 'That hold is already lifted.' };
  h.status = 'lifted';
  h.liftedAt = new Date().toISOString();
  save();
  return { ok: true, value: h };
}
