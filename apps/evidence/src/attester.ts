// The attester: checks a verified Reclaim result against the Taint Zero rules and signs a short EIP-712
// attestation for the contracts. It keeps only what the cross-proof match needs (hashes, amount, date).
// Raw values (names, descriptions, balances, account numbers) are never stored or returned.

import { createHmac } from 'node:crypto';
import { SigningKey, TypedDataEncoder, Wallet, ZeroHash, getAddress, keccak256, toUtf8Bytes } from 'ethers';
import { CHECKS, HOLD_ROWS, PASS_ROWS, STATEMENT_DAYS, UPI_ROWS, type CheckId, type CheckInput } from './checks.js';
import { env } from './env.js';
import {
  fillDirections,
  istDay,
  minEodBalance,
  namesMatch,
  normalizeUtr,
  parseAccount,
  parseDate,
  parseDirection,
  parseHoldRow,
  parseRowText,
  rowShape,
  type StatementRow,
} from './parse.js';
import type {
  Attestation,
  AttestationStatement,
  AttesterInfo,
  HoldAttestation,
  HoldStatement,
  PassStatement,
  RiskFeaturesAttestation,
  RiskFeaturesStatement,
  RuleResult,
  WalletPass,
  ReclaimLink,
} from './types.js';

export const FRESHNESS_MS = 30 * 60_000;
const MIN_ACCOUNT_AGE_MS = 183 * 24 * 3600_000; // ~6 months

/** What the attester keeps per proof for matching UPI proofs against Proof 1 and each other. */
export interface MatchData {
  accountHash?: string;
  accountLast4?: string;
  utrHash?: string;
  amount?: number;
  txnAt?: string;
  direction?: 'debit' | 'credit';
  /** `pass_sbi`: keyed hashes of the holder's name, never the name. */
  name?: NameKeys;
  /** Seller UPI checks: keyed hashes of the words in the credit row, in order, for the sender-name rule. */
  payer?: string[];
}

/** Keyed hashes of a holder's name: each word, each word's prefixes, and the start of the name run together. */
export interface NameKeys {
  words: string[];
  prefixes: string[][];
  runs: string[];
}

export interface Evaluation {
  rules: RuleResult[];
  pass: boolean;
  attestation: Attestation;
  match: MatchData;
  /** `pass_sbi` only, when the rows cover 14 days. */
  riskFeatures?: RiskFeaturesAttestation;
  /** `hold_demo` only, when it passed. */
  hold?: HoldAttestation;
  /** Passed `pass_sbi` started with `buyerWallet`. */
  walletPass?: WalletPass;
  /** The Reclaim proof(s) this result was made from (not part of the signed attestation). */
  reclaim?: ReclaimLink;
}

/** A cryptographically verified Reclaim proof: only these values ever reach the rules. */
export interface VerifiedProof {
  extractedParameters: Record<string, string>;
  context: Record<string, unknown>;
  timestampS: number;
  /** The Reclaim claim identifier (a public hash); links the attestation to this proof. */
  identifier?: string;
}

/** The Reclaim proof(s) behind a result: their claim identifiers and keccak256 of them, sorted and comma-joined. */
export function reclaimLink(identifiers: (string | undefined)[]): ReclaimLink | undefined {
  const ids = [...new Set(identifiers.filter((x): x is string => !!x).map((x) => x.toLowerCase()))].sort();
  return ids.length ? { identifiers: ids, proofHash: keccak256(toUtf8Bytes(ids.join(','))) } : undefined;
}

// ---- key and EIP-712 domain ----

const wallet = env.attesterPrivateKey ? new Wallet(env.attesterPrivateKey) : Wallet.createRandom();
if (!env.attesterPrivateKey) {
  console.warn('ATTESTER_PRIVATE_KEY is not set: using a throwaway key. The signer address changes on restart.');
}
const signingKey: SigningKey = wallet.signingKey;

export const DOMAIN = {
  name: 'TaintZero Attester',
  version: '1',
  chainId: env.chainId,
  ...(env.verifyingContract ? { verifyingContract: env.verifyingContract } : {}),
};

export const TYPES = {
  Attestation: [
    { name: 'tradeId', type: 'string' },
    { name: 'check', type: 'string' },
    { name: 'pass', type: 'bool' },
    { name: 'buyerId', type: 'bytes32' },
    { name: 'utrHash', type: 'bytes32' },
    { name: 'salary', type: 'bool' },
    { name: 'ageVerified', type: 'bool' },
    { name: 'proofTimestamp', type: 'uint64' },
    { name: 'attestedAt', type: 'uint64' },
    { name: 'expiresAt', type: 'uint64' },
  ],
};

/** Rounded risk numbers from the statement rows. Its own types map: ethers refuses unrelated types in one map. */
export const RISK_TYPES = {
  RiskFeatures: [
    { name: 'tradeId', type: 'string' },
    { name: 'buyerId', type: 'bytes32' },
    { name: 'balanceMultiple', type: 'uint8' },
    { name: 'burstSharePct', type: 'uint8' },
    { name: 'quietDays', type: 'uint8' },
    { name: 'attestedAt', type: 'uint64' },
    { name: 'expiresAt', type: 'uint64' },
  ],
};

/** An active hold naming the trade's UTR, for the claim. */
export const HOLD_TYPES = {
  HoldAttestation: [
    { name: 'tradeId', type: 'string' },
    { name: 'holdRefHash', type: 'bytes32' },
    { name: 'utrHash', type: 'bytes32' },
    { name: 'amountPaise', type: 'uint64' },
    { name: 'holdDate', type: 'uint64' },
    { name: 'attestedAt', type: 'uint64' },
    { name: 'expiresAt', type: 'uint64' },
  ],
};

/**
 * A passed `pass_sbi` bound to the buyer's wallet and the seller the buyer named. Signed only for a passed check, so no
 * `check` or `pass` field. Naming the seller stops anyone else from using the pass first.
 */
export const PASS_TYPES = {
  PassAttestation: [
    { name: 'tradeId', type: 'string' },
    { name: 'buyerWallet', type: 'address' },
    { name: 'sellerWallet', type: 'address' },
    { name: 'buyerId', type: 'bytes32' },
    { name: 'salary', type: 'bool' },
    { name: 'ageVerified', type: 'bool' },
    { name: 'proofTimestamp', type: 'uint64' },
    { name: 'attestedAt', type: 'uint64' },
    { name: 'expiresAt', type: 'uint64' },
  ],
};

export const attesterInfo = (): AttesterInfo => ({
  signer: wallet.address,
  domain: DOMAIN,
  types: TYPES,
  primaryType: 'Attestation',
  riskFeatures: { primaryType: 'RiskFeatures', types: RISK_TYPES },
  hold: { primaryType: 'HoldAttestation', types: HOLD_TYPES },
  walletPass: { primaryType: 'PassAttestation', types: PASS_TYPES },
});

/** Keyed hash, so IDs are stable per account / UTR but can't be reversed or linked without the salt. */
const hashId = (kind: string, value: string) => `0x${createHmac('sha256', env.attesterIdSalt).update(`${kind}:${value}`).digest('hex')}`;

// ---- the sender's name: the seller's credit row names the Proof 1 holder ----
// Kept as keyed hashes so no name is stored. UPI rows often cut the name ("ASHA R", "ASHARAO"), so a full word
// next to the start of another name word, or the name run together and cut after the first word, also counts.

const TITLES = new Set(['MR', 'MRS', 'MS', 'MISS', 'SHRI', 'SMT', 'KUM', 'DR']);
const letterTokens = (s: string) => s.toUpperCase().replace(/[^A-Z]+/g, ' ').trim().split(' ').filter(Boolean);
const nameHash = (v: string) => hashId('name', v);

export function nameKeys(name: string | undefined): NameKeys | undefined {
  const words = letterTokens(name ?? '').filter((w) => w.length > 1 && !TITLES.has(w));
  if (!words.length) return undefined;
  const runs = new Set<string>();
  for (const order of words.length > 1 ? [words, [...words].reverse()] : [words]) {
    const run = order.join('');
    // Past the first word: the first name alone isn't the full name run together.
    const from = order.length > 1 ? Math.max(order[0]!.length + 1, 6) : run.length;
    for (let n = from; n <= run.length; n++) runs.add(nameHash(run.slice(0, n)));
  }
  return {
    words: words.map(nameHash),
    prefixes: words.map((w) => Array.from({ length: w.length }, (_, i) => nameHash(w.slice(0, i + 1)))),
    runs: [...runs],
  };
}

export const payerTokens = (row: string) => letterTokens(row).map(nameHash);

/** Whether the credit row's words name the holder. */
export function payerIsHolder(keys: NameKeys | undefined, tokens: string[] | undefined): boolean {
  if (!keys || !tokens?.length) return false;
  const has = new Set(tokens);
  if (keys.words.every((w) => has.has(w))) return true;
  if (tokens.some((t) => keys.runs.includes(t))) return true;
  if (keys.words.length < 2) return false;
  // A full word with the start of another name word beside it ("ASHA R"), or one word further on past a middle name
  // the bank doesn't show ("ASHA KUMARI RA" for ASHA RAO); that further start needs at least 2 letters.
  const startsWord = (n: string | undefined, j: number) => n !== undefined && keys.prefixes.some((p, k) => k !== j && p.includes(n));
  const startsWord2 = (n: string | undefined, j: number) => n !== undefined && keys.prefixes.some((p, k) => k !== j && p.slice(1).includes(n));
  return tokens.some((t, i) => {
    const j = keys.words.indexOf(t);
    if (j < 0) return false;
    return startsWord(tokens[i - 1], j) || startsWord(tokens[i + 1], j) || startsWord2(tokens[i - 2], j) || startsWord2(tokens[i + 2], j);
  });
}

/** Signs `fields` as `types` with the attester key and domain, adding `attestedAt` and the 30-minute `expiresAt`. */
function signTyped<T extends { attestedAt: number; expiresAt: number }>(
  types: Record<string, { name: string; type: string }[]>,
  fields: Omit<T, 'attestedAt' | 'expiresAt'>,
): { statement: T; signature: string; signer: string } {
  const attestedAt = Math.floor(Date.now() / 1000);
  const statement = { ...fields, attestedAt, expiresAt: attestedAt + FRESHNESS_MS / 1000 } as T;
  const digest = TypedDataEncoder.hash(DOMAIN, types, statement);
  return { statement, signature: signingKey.sign(digest).serialized, signer: wallet.address };
}

const sign = (fields: Omit<AttestationStatement, 'attestedAt' | 'expiresAt'>): Attestation => signTyped<AttestationStatement>(TYPES, fields);

/** A salary credit in a statement row's description. */
const SALARY = /salary|\bsal\b|payroll/i;

/**
 * The rounded risk numbers, from statement rows that cover the last `STATEMENT_DAYS` days.
 * - balanceMultiple: lowest end-of-day balance ÷ trade amount, rounded down to 0, 1, 2, 5 or 10.
 * - burstSharePct: non-salary credits of the last 3 days as a share of today's balance, 0–100 in steps of 10.
 *   Salary is left out: a monthly salary after a quiet fortnight is not the rented-mule pattern.
 * - quietDays: days of the last `STATEMENT_DAYS` (IST), from the oldest row read, with no transaction.
 */
export function riskNumbers(rows: StatementRow[], minBalance: number, amountInr: number, now = new Date()) {
  const ratio = amountInr > 0 ? minBalance / amountInr : 0;
  const balanceMultiple = [10, 5, 2, 1].find((m) => ratio >= m) ?? 0;
  const ordered = [...rows].sort((a, b) => a.at.getTime() - b.at.getTime());
  // Today's balance is the newest row's. Rows carry a date, not a time, so several can share the latest day: the newest
  // of those is the first one listed when the table runs newest first (as YONO's does), else the last one.
  const latest = ordered.at(-1)?.at.getTime();
  const sameDay = rows.filter((r) => r.at.getTime() === latest);
  const newestFirst = rows.length < 2 || rows[0]!.at.getTime() >= rows.at(-1)!.at.getTime();
  const current = (newestFirst ? sameDay[0] : sameDay.at(-1))?.balance ?? 0;
  const since = now.getTime() - 3 * 24 * 3600_000;
  const burst = ordered
    .filter((r) => r.direction === 'credit' && r.at.getTime() >= since && !SALARY.test(r.description))
    .reduce((s, r) => s + r.amount, 0);
  const burstSharePct = current > 0 ? Math.min(100, Math.round((burst / current) * 10) * 10) : 0;
  // Quiet days count only days the rows read actually cover. A short read (fewer rows than asked for) shows just the
  // newest part of the window: days before its oldest row are unknown, not quiet.
  const oldestDay = ordered.length ? istDay(ordered[0]!.at) : istDay(now);
  const window = new Set(
    Array.from({ length: STATEMENT_DAYS }, (_, i) => istDay(new Date(now.getTime() - i * 24 * 3600_000))).filter((d) => d >= oldestDay),
  );
  const active = new Set(ordered.map((r) => istDay(r.at)).filter((d) => window.has(d)));
  return { balanceMultiple, burstSharePct, quietDays: window.size - active.size };
}

// ---- rules ----

const required = (rule: string, pass: boolean, note?: string): RuleResult => ({ rule, pass, kind: 'required', ...(note ? { note } : {}) });

/**
 * Applies the rules for `check` to the verified proofs of one session.
 * `startedAt` is when the session was created: the proof must come within 30 minutes of it.
 */
export function evaluate(check: CheckId, input: CheckInput, proofs: VerifiedProof[], startedAt: Date): Evaluation {
  const params: Record<string, string> = Object.assign({}, ...proofs.map((p) => p.extractedParameters));
  const rules: RuleResult[] = [];
  const match: MatchData = {};

  // Every proof: bound to this trade, and fresh.
  rules.push(
    required('Tied to this trade', proofs.length > 0 && proofs.every((p) => p.context?.tzTradeId === input.tradeId), 'Every proof carries the trade ID as its context.'),
  );
  const ts = Math.min(...proofs.map((p) => p.timestampS));
  const ageMs = Math.abs(ts * 1000 - startedAt.getTime());
  rules.push(
    required(
      'Fresh (within 30 minutes)',
      Number.isFinite(ts) && ageMs <= FRESHNESS_MS && Date.now() - ts * 1000 <= FRESHNESS_MS,
      Number.isFinite(ts) ? `Proof made ${Math.round(ageMs / 60_000)} min after the session started.` : 'No proof timestamp.',
    ),
  );

  const account = parseAccount(params.account_number);
  if (account) {
    match.accountLast4 = account.digits.slice(-4);
    if (!account.masked) match.accountHash = hashId('acct', account.digits);
  }

  let buyerId = ZeroHash;
  let salary = false;
  let ageVerified = false;
  let risk: ReturnType<typeof riskNumbers> | undefined;
  let hold: Omit<HoldStatement, 'attestedAt' | 'expiresAt'> | undefined;
  const holderRule = () =>
    input.buyerName
      ? required('Holder name matches trading name', namesMatch(params.account_holder_name, input.buyerName))
      : required('Holder name revealed', !!params.account_holder_name?.trim());

  if (check === 'pass_sbi') {
    rules.push(required('Account number revealed', !!account, account?.masked ? 'The bank masked part of the number; the ID uses the visible digits.' : undefined));
    if (account) buyerId = hashId('buyer', account.digits);
    rules.push(holderRule());
    match.name = nameKeys(params.account_holder_name);

    // YONO shows no opening date, so age can't gate the pass. It is signed as `ageVerified` instead, and an
    // unproven age raises the underwriters' premium rather than blocking the trade.
    const opened = parseDate(params.account_opening_date);
    ageVerified = !!opened && Date.now() - opened.getTime() >= MIN_ACCOUNT_AGE_MS;
    rules.push({
      rule: 'Account at least 6 months old',
      pass: ageVerified,
      kind: 'risk',
      ...(ageVerified ? {} : { note: "Not proven: SBI doesn't show an opening date. Underwriters price this in." }),
    });

    const asked = Array.from({ length: PASS_ROWS }, (_, i) => params[`row_${i + 1}`]);
    const rows = fillDirections(asked.map((v) => parseRowText(v)).filter((r) => r !== undefined));
    const usable = rows.length > 0 && rows.every((r) => r.balance !== undefined);
    // Shape only (which parts parsed), never the values: shows how the agent wrote the rows.
    const shapes = asked.map((v, i) => (v?.trim() ? `row ${i + 1}: ${rowShape(v)}` : undefined)).filter(Boolean);
    rules.push(required('Statement rows readable', usable, `${shapes.length} of ${PASS_ROWS} row(s) returned, ${rows.length} parsed.${usable ? '' : ` ${shapes.join('; ')}`}`));

    // The rows cover 14 days when the oldest one predates the window, or the table had fewer rows than asked for.
    const oldest = rows.reduce<Date | undefined>((o, r) => (!o || r.at < o ? r.at : o), undefined);
    const covers = usable && (oldest!.getTime() <= Date.now() - STATEMENT_DAYS * 24 * 3600_000 || shapes.length < PASS_ROWS);
    rules.push(required(`Rows cover the last ${STATEMENT_DAYS} days`, covers, covers ? undefined : 'More rows than were read fall inside the window.'));
    const minBal = covers ? minEodBalance(rows, undefined, STATEMENT_DAYS) : undefined;
    rules.push(required(`Lowest end-of-day balance in ${STATEMENT_DAYS} days ≥ trade amount (₹${input.amountInr})`, minBal !== undefined && minBal >= input.amountInr));

    salary = rows.some((r) => r.direction === 'credit' && SALARY.test(r.description));
    rules.push({ rule: 'Salary credit in the rows read', pass: salary, kind: 'bonus' });

    // Rounded risk numbers for the insurers, only when the rows cover the whole 14-day window.
    if (covers && minBal !== undefined && account) risk = riskNumbers(rows, minBal, input.amountInr);
    rules.push({
      rule: `Risk numbers signed (rows cover ${STATEMENT_DAYS} days)`,
      pass: !!risk,
      kind: 'bonus',
      ...(risk ? {} : { note: 'Not signed: the rows read do not cover the window. Insurers price from salary and age only.' }),
    });
  } else if (check === 'hold_demo') {
    // Demo Bank Holds table: reference | UTR | amount | date placed | status. Find the active hold naming the UTR.
    rules.push(required('Account number revealed', !!account));
    const wantUtr = normalizeUtr(input.utr);
    const raws = Array.from({ length: HOLD_ROWS }, (_, i) => params[`row_${i + 1}`]).filter((v): v is string => !!v?.trim());
    const parsed = raws.map(parseHoldRow).filter((h) => h !== undefined);
    const hit = wantUtr ? parsed.find((h) => h.utr === wantUtr) : undefined;
    rules.push(required('UTR given', !!wantUtr));
    rules.push(required('Hold naming the UTR found', !!hit, `${raws.length} row(s) returned, ${parsed.length} parsed.`));
    rules.push(required('Hold is active', hit?.status === 'active'));
    rules.push(required('Hold amount readable', !!hit?.amount && hit.amount > 0));
    // Bank tables show the date only; it can't be later than today.
    rules.push(required('Hold date readable', !!hit?.at && hit.at.getTime() <= Date.now() + 24 * 3600_000));
    if (wantUtr) match.utrHash = hashId('utr', wantUtr);
    if (hit?.amount && hit.at) {
      hold = {
        tradeId: input.tradeId,
        holdRefHash: hashId('hold', hit.reference),
        utrHash: match.utrHash!,
        amountPaise: Math.round(hit.amount * 100),
        holdDate: Math.floor(hit.at.getTime() / 1000),
      };
    }
  } else if (check === 'details_sbi') {
    rules.push(required('Account number revealed', !!account));
    if (account) buyerId = hashId('buyer', account.digits);
    rules.push(holderRule());
    const opened = parseDate(params.oldest_statement_date);
    ageVerified = !!opened && Date.now() - opened.getTime() >= MIN_ACCOUNT_AGE_MS;
    rules.push({ rule: 'Account at least 6 months old', pass: ageVerified, kind: 'risk' });
  } else if (check === 'age_email_sbi') {
    const from = `${params.signing_domain ?? ''} ${params.sender ?? ''}`.toLowerCase();
    rules.push(required('Email signed by SBI', /(^|[\s@.])sbi\.(co\.in|bank\.in)\b/.test(from)));
    const raw = params.email_date?.trim();
    const sent = raw && /^\d{10,13}$/.test(raw) ? new Date(Number(raw) * (raw.length === 10 ? 1000 : 1)) : parseDate(raw);
    ageVerified = !!sent && Date.now() - sent.getTime() >= MIN_ACCOUNT_AGE_MS;
    rules.push(required('Email at least 6 months old', ageVerified, sent ? undefined : 'Email date not readable.'));
    rules.push({ rule: 'Account number in the email', pass: !!account, kind: 'bonus' });
  } else {
    // UPI checks: the agent copies the newest rows as shown; find the paid row here. Banks put the UTR in the
    // description (SBI: UPI/DR/<UTR>/...). With no UTR given, take the newest row with the amount and direction.
    const expected = CHECKS[check].party === 'buyer' ? 'debit' : 'credit';
    const raws = Array.from({ length: UPI_ROWS }, (_, i) => params[`row_${i + 1}`]).filter((v): v is string => !!v?.trim());
    const kotak = CHECKS[check].bank === 'KOTAK';
    const parsed = raws.flatMap((raw) => {
      const row = parseRowText(raw, { balanceOptional: kotak });
      // Kotak marks money out with a minus sign and leaves money in unsigned (no Dr/Cr, no balance to compare).
      if (row && kotak && !row.direction) row.direction = 'credit';
      return row ? [{ raw, row }] : [];
    });
    const filled = fillDirections(parsed.map((p) => p.row));
    const withDir = parsed.map((p) => ({ raw: p.raw, row: filled.find((f) => f.at === p.row.at && f.amount === p.row.amount && f.balance === p.row.balance) ?? p.row }));
    const wantUtr = normalizeUtr(input.utr);
    const hit = wantUtr
      ? withDir.find((r) => normalizeUtr(r.raw)?.includes(wantUtr))
      : withDir.find((r) => r.row.direction === expected && Math.abs(r.row.amount - input.amountInr) < 0.005);
    const utr = wantUtr && hit ? wantUtr : hit?.raw.match(/\b\d{12}\b/)?.[0];
    const direction = hit?.row.direction ?? parseDirection(hit?.raw);

    if (utr) match.utrHash = hashId('utr', utr);
    match.amount = hit?.row.amount;
    match.txnAt = hit?.row.at.toISOString();
    match.direction = direction;
    if (hit && expected === 'credit') match.payer = payerTokens(hit.raw);

    rules.push(
      required(
        wantUtr ? 'Row with the given UTR found' : 'Payment row found',
        !!hit,
        `${raws.length} row(s) returned, ${parsed.length} parsed.${hit || !raws.length ? '' : ` ${raws.map((v, i) => `row ${i + 1}: ${rowShape(v)}`).join('; ')}`}`,
      ),
    );
    rules.push(required('UTR revealed', !!utr));
    rules.push(required(`Amount equals trade amount (₹${input.amountInr})`, match.amount !== undefined && Math.abs(match.amount - input.amountInr) < 0.005));
    // Bank tables show the date only, so the 30-minute window is checked on the proof time, not the row.
    rules.push(required('Payment dated today or yesterday (IST)', !!hit && Date.now() - hit.row.at.getTime() <= 48 * 3600_000));
    rules.push(required(`Payment is a ${expected}`, direction === expected));
    rules.push(required('Account number revealed', !!account));
  }

  const pass = rules.filter((r) => r.kind === 'required').every((r) => r.pass);
  const attestation = sign({
    tradeId: input.tradeId,
    check,
    pass,
    buyerId,
    utrHash: match.utrHash ?? ZeroHash,
    salary,
    ageVerified,
    proofTimestamp: Number.isFinite(ts) ? ts : 0,
  });
  const riskFeatures =
    risk && buyerId !== ZeroHash ? signTyped<RiskFeaturesStatement>(RISK_TYPES, { tradeId: input.tradeId, buyerId, ...risk }) : undefined;
  const holdAttestation = pass && hold ? signTyped<HoldStatement>(HOLD_TYPES, hold) : undefined;
  const walletPass = signWalletPass(check, input.buyerWallet, input.sellerWallet, attestation);
  const reclaim = reclaimLink(proofs.map((p) => p.identifier));
  return {
    rules,
    pass,
    attestation,
    match,
    ...(riskFeatures && { riskFeatures }),
    ...(holdAttestation && { hold: holdAttestation }),
    ...(walletPass && { walletPass }),
    ...(reclaim && { reclaim }),
  };
}

/**
 * Signs a `PassAttestation` that binds a passed `pass_sbi` to the buyer's wallet and the named seller. It copies the fields and timestamps
 * of the proof's own attestation, so both expire together. Undefined unless the check is a passed `pass_sbi` and a
 * both wallets were given.
 */
export function signWalletPass(
  check: CheckId,
  buyerWallet: string | undefined,
  sellerWallet: string | undefined,
  a: Attestation,
): WalletPass | undefined {
  if (check !== 'pass_sbi' || !a.statement.pass || !buyerWallet || !sellerWallet) return undefined;
  const s = a.statement;
  const statement: PassStatement = {
    tradeId: s.tradeId,
    buyerWallet: getAddress(buyerWallet),
    sellerWallet: getAddress(sellerWallet),
    buyerId: s.buyerId,
    salary: s.salary,
    ageVerified: s.ageVerified,
    proofTimestamp: s.proofTimestamp,
    attestedAt: s.attestedAt,
    expiresAt: s.expiresAt,
  };
  const digest = TypedDataEncoder.hash(DOMAIN, PASS_TYPES, statement);
  return { statement, signature: signingKey.sign(digest).serialized, signer: wallet.address };
}

// ---- trade-level UPI match (Proof 2, both sides) ----

const sameAccount = (a?: MatchData, b?: MatchData) =>
  !!a && !!b && (a.accountHash && b.accountHash ? a.accountHash === b.accountHash : !!a.accountLast4 && a.accountLast4 === b.accountLast4);

/**
 * The payment match the escrow releases on. The seller's passed proof is always needed: the credit with the trade
 * amount is in the seller's account. With the buyer's proof too, both sides must agree and the debit must come from
 * the Proof 1 account. Without it, the credit row must name the Proof 1 holder. Either way a UTR pays for one trade.
 */
export function matchPayment(tradeId: string, pass: MatchData | undefined, buyer: MatchData | undefined, seller: MatchData, utrUsedElsewhere = false) {
  const rules: RuleResult[] = [];
  const named = payerIsHolder(pass?.name, seller.payer);
  const nameNote = !pass ? 'Proof 1 has not run for this trade.' : !pass.name ? 'Proof 1 did not read the holder name.' : undefined;
  if (buyer) {
    const sameDay = !!buyer.txnAt && !!seller.txnAt && buyer.txnAt.slice(0, 10) === seller.txnAt.slice(0, 10);
    rules.push(
      required('Same UTR on both sides', !!buyer.utrHash && buyer.utrHash === seller.utrHash),
      required('Same amount on both sides', buyer.amount !== undefined && seller.amount !== undefined && Math.abs(buyer.amount - seller.amount) < 0.005),
      required('Same day on both sides', sameDay),
      // Masked account numbers fall back to the last 4 digits.
      required("Buyer's debit comes from the Proof 1 account", sameAccount(pass, buyer), pass ? undefined : 'Proof 1 has not run for this trade.'),
      // The account match already ties the payment to the buyer; banks shorten names, so the name only informs here.
      { rule: "Sender's name matches the buyer's bank account", pass: named, kind: 'bonus', ...(nameNote ? { note: nameNote } : {}) },
    );
  } else {
    rules.push(required("Sender's name matches the buyer's bank account", named, nameNote));
  }
  rules.push(required('UTR not used by another trade', !!seller.utrHash && !utrUsedElsewhere));
  const ok = rules.filter((r) => r.kind === 'required').every((r) => r.pass);
  const attestation = sign({
    tradeId,
    check: 'payment_match',
    pass: ok,
    buyerId: ZeroHash,
    utrHash: seller.utrHash ?? buyer?.utrHash ?? ZeroHash,
    salary: false,
    ageVerified: false,
    proofTimestamp: 0,
  });
  return { pass: ok, rules, attestation };
}
