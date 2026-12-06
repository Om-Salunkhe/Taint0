// Lenient parsers for values Reclaim's AI agent copies off bank pages "as shown" (SBI YONO, ICICI).
// Tested against real SBI rows: "date | description | amount | balance", and plain text without pipes.

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};

/** "₹1,23,456.78", "INR 500.00 Cr", "-2,000" → number of rupees. */
export function parseAmount(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const m = raw.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  if (!m) return undefined;
  return Math.abs(Number(m[0]));
}

/**
 * Indian bank formats: 05/11/2024, 05-11-2024, 05-Nov-2024, 5 Nov 2024, 2024-11-05, with an optional time
 * (14:32, 14:32:10, 02:32 PM). Day comes before month (Indian convention). Interpreted in IST.
 */
export function parseDate(raw: string | undefined): Date | undefined {
  if (!raw) return undefined;
  const s = raw.trim();
  let y: number | undefined, mo: number | undefined, d: number | undefined;

  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  if (!m && (m = s.match(/(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{2,4})/))) {
    [d, mo, y] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  }
  if (!m && (m = s.match(/(\d{1,2})[\s\-/]*([A-Za-z]{3,4})[A-Za-z]*[\s\-/,]*(\d{2,4})/))) {
    [d, mo, y] = [Number(m[1]), MONTHS[m[2].toLowerCase()], Number(m[3])];
  }
  if (!m && (m = s.match(/([A-Za-z]{3,4})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})/))) {
    [mo, d, y] = [MONTHS[m[1].toLowerCase()], Number(m[2]), Number(m[3])];
  }
  // "02 Dec" with no year (statement tables): this year, or last year if that date is still ahead.
  if (!m && (m = s.match(/\b(\d{1,2})[\s\-]*([A-Za-z]{3})[a-z]*\b/i)) && MONTHS[m[2].toLowerCase()] !== undefined) {
    [d, mo] = [Number(m[1]), MONTHS[m[2].toLowerCase()]];
    const nowIst = new Date(Date.now() + 330 * 60_000);
    y = nowIst.getUTCFullYear();
    if (Date.UTC(y, mo, d) > nowIst.getTime()) y -= 1;
  }
  if (y === undefined || mo === undefined || d === undefined || Number.isNaN(mo)) return undefined;
  if (y < 100) y += 2000;

  let hh = 0, mm = 0, ss = 0;
  const t = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?/);
  if (t) {
    hh = Number(t[1]);
    mm = Number(t[2]);
    ss = Number(t[3] ?? 0);
    const ampm = t[4]?.toLowerCase();
    if (ampm === 'pm' && hh < 12) hh += 12;
    if (ampm === 'am' && hh === 12) hh = 0;
  }
  // IST is UTC+05:30.
  const ms = Date.UTC(y, mo, d, hh, mm, ss) - 330 * 60_000;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Digits of an account number, and whether the bank masked part of it (XXXXXX1234). */
export function parseAccount(raw: string | undefined): { digits: string; masked: boolean } | undefined {
  if (!raw) return undefined;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return undefined;
  return { digits, masked: /[xX*•]/.test(raw) };
}

export const normalizeUtr = (raw: string | undefined) => raw?.replace(/[^0-9A-Za-z]/g, '').toUpperCase() || undefined;

export function parseDirection(raw: string | undefined): 'debit' | 'credit' | undefined {
  const s = raw?.toLowerCase() ?? '';
  if (/\b(dr|debit|debited|withdrawal|sent|paid)\b|transfer to|atm/.test(s)) return 'debit';
  if (/\b(cr|credit|credited|deposit|received)\b|transfer from|by transfer/.test(s)) return 'credit';
  return undefined;
}

// A money value has a currency mark, a thousands comma or decimals, so UPI reference numbers and dates don't count.
// A comma counts only between digit groups (1,000 or 1,23,456): "06 Dec 2026, UPI/..." is a year and a separator.
const MONEY = /([-+−]?)\s*(₹|rs\.?\s*|inr\s*)?(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d/]|\.\d)/gi;
const moneyIn = (s: string) => [...s.matchAll(MONEY)].filter((m) => m[2] || /[,.]/.test(m[3]));

/** Shape of a copied row without its values, for diagnosing parse failures. */
export function rowShape(raw: string | undefined): string {
  const s = raw?.trim();
  if (!s) return 'empty';
  const r = parseRowText(s);
  return [
    `date ${r ? 'ok' : parseDate(s) ? 'only-after-amounts' : 'NO'}`,
    `money ${moneyIn(s).length}`,
    `pipes ${s.split('|').length - 1}`,
    `dir ${r?.direction ?? 'NO'}`,
    `bal ${r?.balance !== undefined ? 'ok' : 'NO'}`,
  ].join(', ');
}

/** Fills missing directions from consecutive balances: a balance that rose by the amount was a credit. */
export function fillDirections(rows: StatementRow[]): StatementRow[] {
  // Oldest first. A table listed newest first (as YONO's is) is reversed before sorting, so rows that share a date also
  // end up oldest first: rows carry a date, not a time.
  const ordered = [...rows];
  if (ordered.length > 1 && ordered[0]!.at > ordered[ordered.length - 1]!.at) ordered.reverse();
  ordered.sort((a, b) => a.at.getTime() - b.at.getTime());
  return ordered.map((r, i) => {
    if (r.direction || r.balance === undefined) return r;
    const prev = ordered[i - 1]?.balance;
    if (prev !== undefined) {
      if (Math.abs(prev + r.amount - r.balance) < 0.01) return { ...r, direction: 'credit' };
      if (Math.abs(prev - r.amount - r.balance) < 0.01) return { ...r, direction: 'debit' };
    }
    return r;
  });
}

/**
 * One statement row copied as on-screen text, e.g. "02 Dec 2026 UPI/DR/412300001111/SHOP -500.00 12,345.67".
 * The last two money values are the amount and the balance; the direction comes from a sign or the description.
 */
export function parseRowText(raw: string | undefined, opts: { balanceOptional?: boolean } = {}): StatementRow | undefined {
  const s = raw?.trim();
  if (!s || NONE.test(s)) return undefined;
  if (s.includes('|')) return parseStatementRows(s)?.[0];
  const money = moneyIn(s);
  // Kotak's recent transactions show no balance: one money value is the amount, where the caller allows it.
  if (money.length < (opts.balanceOptional ? 1 : 2)) return undefined;
  const [amt, bal] = money.length >= 2 ? money.slice(-2) : [money[0]!, undefined];
  // Read the date only before the amounts: "5,000.00 10,000.00" would otherwise look like 0.00.10.
  const at = parseDate(s.slice(0, amt.index));
  if (!at) return undefined;
  const description = s.slice(0, amt.index).trim();
  const sign = amt[1] === '-' || amt[1] === '−' ? 'debit' : amt[1] === '+' ? 'credit' : undefined;
  return {
    at,
    description,
    amount: parseAmount(amt[3])!,
    direction: sign ?? parseDirection(description) ?? parseDirection(s.slice(amt.index! + amt[0].length)),
    balance: bal && parseAmount(bal[3]),
  };
}

/** Name comparison that ignores case, punctuation, titles and word order. */
export function namesMatch(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const words = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w && !['mr', 'mrs', 'ms', 'shri', 'smt', 'kum', 'dr'].includes(w))
      .sort()
      .join(' ');
  return words(a) === words(b);
}

export interface StatementRow {
  at: Date;
  description: string;
  amount: number;
  direction?: 'debit' | 'credit';
  balance?: number;
}

const NONE = /^(none|no|nil|n\/a|na|no transactions?.*|\[\])$/i;

/** One field of a JSON row, by the first key that matches. */
const pick = (o: Record<string, unknown>, re: RegExp) => {
  const k = Object.keys(o).find((key) => re.test(key));
  return k === undefined || o[k] == null ? undefined : String(o[k]);
};

/**
 * Statement rows as the agent copies them: "date | description | amount | Dr/Cr | balance" per line, or a JSON
 * array of objects / arrays. Returns [] for an explicit "none", undefined when nothing is readable.
 */
export function parseStatementRows(raw: string | undefined): StatementRow[] | undefined {
  const s = raw?.trim();
  if (!s) return undefined;
  if (NONE.test(s)) return [];

  let cells: string[][] | undefined;
  try {
    const json = JSON.parse(s);
    if (Array.isArray(json)) {
      cells = json.map((r) => {
        if (Array.isArray(r)) return r.map(String);
        if (r && typeof r === 'object') {
          const o = r as Record<string, unknown>;
          const debit = pick(o, /withdraw|debit/i);
          const credit = pick(o, /deposit|credit/i);
          const amount = pick(o, /^amount|amt/i) ?? (parseAmount(debit) ? debit : credit);
          const dir = pick(o, /type|dr.?cr|direction/i) ?? (parseAmount(debit) ? 'Dr' : parseAmount(credit) ? 'Cr' : '');
          return [pick(o, /date/i) ?? '', pick(o, /desc|narration|particular|remark/i) ?? '', amount ?? '', dir, pick(o, /balance/i) ?? ''];
        }
        return [String(r)];
      });
    }
  } catch {
    // Not JSON: one row per line.
  }
  cells ??= s.split(/\r?\n|;(?=\s*\d)/).map((line) => line.split('|').map((c) => c.trim()));

  const rows: StatementRow[] = [];
  for (const c of cells) {
    if (c.length < 3) continue;
    const at = parseDate(c[0]);
    if (!at) continue;
    // Any column layout: SBI "date | description | amount | balance", "date | description | amount | Dr/Cr | balance",
    // ICICI "date | mode | particulars | deposit | withdrawal | balance" (one of the two amounts empty).
    // Money cells have a currency mark, comma or decimals; the last is the balance, the one before it the amount.
    const rest = c.slice(1);
    const money = rest.map((v, i) => ({ v, i })).filter(({ v }) => moneyIn(v).length === 1 && !/[a-z]{3}/i.test(v.replace(/rs|inr|cr|dr/gi, '')));
    if (!money.length) continue;
    const amountCell = money.length >= 2 ? money[money.length - 2] : money[0];
    const balanceCell = money.length >= 2 ? money[money.length - 1] : undefined;
    const text = rest.filter((_, i) => !money.some((m) => m.i === i));
    const description = text.reduce((a, b) => (b.length > a.length ? b : a), '');
    const sign = moneyIn(amountCell.v)[0]![1];
    rows.push({
      at,
      description,
      amount: parseAmount(amountCell.v)!,
      // An explicit Dr/Cr cell or marker wins; then a +/- sign on the amount (Kotak); else the description (UPI/DR,
      // UPI/CR); else balances decide later.
      direction:
        parseDirection(text.find((t) => /^(dr|cr|debit|credit)\.?$/i.test(t))) ??
        parseDirection(amountCell.v) ??
        (sign === '+' ? 'credit' : sign === '-' || sign === '−' ? 'debit' : undefined) ??
        parseDirection(description),
      balance: balanceCell && parseAmount(balanceCell.v),
    });
  }
  return rows.length ? rows : undefined;
}

/** One row of the Demo Bank "Holds" table: reference, UTR, amount, date placed, status. */
export interface HoldRow {
  reference: string;
  utr?: string;
  amount?: number;
  at?: Date;
  status?: 'active' | 'lifted';
}

/**
 * A Holds-table row as the agent copies it, with or without pipes, e.g.
 * "HOLD-7F3A9C21 | 412345678901 | ₹500.00 | 04 Dec 2026 | Active". The reference starts with "HOLD-"; the UTR is the
 * 12-digit number; the amount is the money value; the date is read from what is left.
 */
export function parseHoldRow(raw: string | undefined): HoldRow | undefined {
  const s = raw?.trim();
  if (!s || NONE.test(s)) return undefined;
  const reference = s.match(/\bHOLD-[A-Z0-9]{4,}\b/i)?.[0].toUpperCase();
  if (!reference) return undefined;
  const rest = s.replace(new RegExp(reference, 'i'), ' ');
  const utr = rest.match(/\b\d{12}\b/)?.[0];
  const money = moneyIn(rest);
  const amount = money.length ? parseAmount(money[0][3]) : undefined;
  let leftover = rest;
  if (utr) leftover = leftover.replace(utr, ' ');
  if (money.length) leftover = leftover.replace(money[0][0], ' ');
  const cells = leftover.includes('|') ? leftover.split('|') : [leftover];
  const at = cells.map((c) => parseDate(c)).find(Boolean);
  const status = /\blifted\b/i.test(s) ? 'lifted' : /\bactive\b/i.test(s) ? 'active' : undefined;
  return { reference, utr, amount, at, status };
}

/** "YYYY-MM-DD" of the IST calendar day of `d`. */
export const istDay = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);

/**
 * Lowest end-of-day balance over the last `days` IST days ending today.
 * Uses each row's balance-after; days without rows carry the previous balance. Before the first row, the balance
 * is worked back from that row (balance − credit, or balance + debit). With no rows, the balance never moved.
 */
export function minEodBalance(rows: StatementRow[], currentBalance: number | undefined, days: number, now = new Date()): number | undefined {
  // Statements are often newest first; sort oldest first, keeping same-day order as listed.
  const ordered = [...rows];
  if (ordered.length > 1 && ordered[0].at > ordered[ordered.length - 1].at) ordered.reverse();
  ordered.sort((a, b) => a.at.getTime() - b.at.getTime());

  if (!ordered.length) return currentBalance;
  // Only balances matter; the oldest row's direction is needed to work back the balance before it.
  if (ordered.some((r) => r.balance === undefined)) return undefined;

  const first = ordered[0];
  // Unknown direction: assume a credit, which gives the lower (safer) opening balance.
  let balance = first.direction === 'debit' ? first.balance! + first.amount : first.balance! - first.amount;
  const eod = new Map<string, number>();
  for (const r of ordered) eod.set(istDay(r.at), r.balance!);

  let min = Infinity;
  for (let i = days - 1; i >= 0; i--) {
    const day = istDay(new Date(now.getTime() - i * 24 * 3600_000));
    if (eod.has(day)) balance = eod.get(day)!;
    else {
      // Rows dated before the window still set the opening balance for it.
      const before = ordered.filter((r) => istDay(r.at) < day).pop();
      if (before) balance = before.balance!;
    }
    min = Math.min(min, balance);
  }
  return min;
}
