// The agents' private records in one SQLite file (Node's built-in node:sqlite): topic messages seen, each insurer's
// quotes, policies and learning record, step traces, x402 payments, approvals, and the buyer, seller and recovery
// workflows. The persistent buyer ID lives only here and in the evidence service, never on a topic.

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { GroupKey, InsurerKey, TopicName } from './config.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS cursors (topic TEXT PRIMARY KEY, ts TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages (
  topic TEXT NOT NULL, seq INTEGER NOT NULL, trade_id TEXT NOT NULL, payer TEXT NOT NULL,
  consensus_ts TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (topic, seq));
CREATE INDEX IF NOT EXISTS messages_trade ON messages (trade_id, topic);
CREATE TABLE IF NOT EXISTS agent_quotes (
  agent TEXT NOT NULL, trade_id TEXT NOT NULL, buyer_id TEXT, group_key TEXT NOT NULL, decision TEXT NOT NULL,
  offers TEXT NOT NULL, trade_micro TEXT, trade_paise TEXT, reason TEXT NOT NULL, trace_hash TEXT NOT NULL,
  created_at TEXT NOT NULL, PRIMARY KEY (agent, trade_id));
CREATE TABLE IF NOT EXISTS policies (
  agent TEXT NOT NULL, trade_id TEXT NOT NULL, buyer_id TEXT, group_key TEXT NOT NULL, cover_pct INTEGER NOT NULL,
  trade_micro TEXT NOT NULL, trade_paise TEXT NOT NULL, cover_micro TEXT NOT NULL, share_bps INTEGER NOT NULL,
  fee_bps INTEGER NOT NULL, start_at INTEGER NOT NULL, end_at INTEGER NOT NULL, status TEXT NOT NULL, closed_at INTEGER,
  held_paise TEXT, PRIMARY KEY (agent, trade_id));
CREATE TABLE IF NOT EXISTS traces (agent TEXT NOT NULL, trade_id TEXT NOT NULL, steps TEXT NOT NULL, hash TEXT NOT NULL,
  created_at TEXT NOT NULL, PRIMARY KEY (agent, trade_id));
CREATE TABLE IF NOT EXISTS x402_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, payer TEXT NOT NULL, payee TEXT NOT NULL,
  trade_id TEXT NOT NULL, amount_micro TEXT NOT NULL, tx_id TEXT, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS flagged (agent TEXT NOT NULL, buyer_id TEXT NOT NULL, reason TEXT NOT NULL, at TEXT NOT NULL,
  PRIMARY KEY (agent, buyer_id));
CREATE TABLE IF NOT EXISTS approvals (id TEXT PRIMARY KEY, agent TEXT NOT NULL, trade_id TEXT NOT NULL, amount_inr REAL NOT NULL,
  reason TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, decided_at TEXT);
CREATE TABLE IF NOT EXISTS pauses (agent TEXT PRIMARY KEY, until INTEGER NOT NULL, reason TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS workflows (role TEXT NOT NULL, trade_id TEXT NOT NULL, state TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (role, trade_id));
`;

/**
 * `choice`: the seller's cover choice for a trade. `payee`: the seller's UPI ID for a trade (`offer-payee`: for an
 * offer, until it is matched); private, never served but as the payment QR code. `listing`: a buyer in the matching
 * agent's directory.
 */
export type WorkflowRole = 'buyer' | 'seller' | 'recovery' | 'choice' | 'lead' | 'payee' | 'offer-payee' | 'listing' | 'offer' | 'review';

export interface StoredMessage {
  topic: TopicName;
  seq: number;
  tradeId: string;
  payer: string;
  consensusTs: string;
  body: unknown;
}

export interface QuoteOffer {
  coverPct: number;
  feeBps: number;
  shareBps: number;
  startRateBps: number;
  lockBps: number;
}

export interface QuoteRecord {
  agent: InsurerKey;
  tradeId: string;
  buyerId?: string;
  group: GroupKey;
  decision: 'quote' | 'refuse';
  offers: QuoteOffer[];
  tradeMicro?: string;
  tradePaise?: string;
  reason: string;
  traceHash: string;
  createdAt: string;
}

export interface PolicyRecord {
  agent: InsurerKey;
  tradeId: string;
  buyerId?: string;
  group: GroupKey;
  /** Cover as percent of the trade amount. */
  coverPct: number;
  tradeMicro: string;
  tradePaise: string;
  /** Cover in micro-USDC: trade × coverPct / 100. */
  coverMicro: string;
  /** This insurer's share of the cover. */
  shareBps: number;
  /** Fee in bps of the trade amount, for the whole cover. */
  feeBps: number;
  startAt: number;
  endAt: number;
  /** `cancelled`: the policy never started (refunded, expired or never locked); learning leaves it out. */
  status: 'active' | 'closed' | 'claimed' | 'cancelled';
  closedAt?: number;
  /** Amount the bank held, in paise, once a claim is proven. */
  heldPaise?: string;
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? undefined : String(v));
const num = (v: unknown) => (v === null || v === undefined ? undefined : Number(v));

export class Store {
  readonly db: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec(SCHEMA);
  }

  // ---- topic cursors and messages ----

  cursor(topic: TopicName): string | undefined {
    return str((this.db.prepare('SELECT ts FROM cursors WHERE topic = ?').get(topic) as Row | undefined)?.ts);
  }

  setCursor(topic: TopicName, ts: string) {
    this.db.prepare('INSERT INTO cursors (topic, ts) VALUES (?, ?) ON CONFLICT(topic) DO UPDATE SET ts = excluded.ts').run(topic, ts);
  }

  saveMessage(m: StoredMessage) {
    this.db
      .prepare('INSERT OR IGNORE INTO messages (topic, seq, trade_id, payer, consensus_ts, body) VALUES (?, ?, ?, ?, ?, ?)')
      .run(m.topic, m.seq, m.tradeId, m.payer, m.consensusTs, JSON.stringify(m.body));
  }

  messages(topic: TopicName, tradeId: string): StoredMessage[] {
    return (this.db.prepare('SELECT * FROM messages WHERE topic = ? AND trade_id = ? ORDER BY seq').all(topic, tradeId) as Row[]).map((r) => ({
      topic: r.topic as TopicName,
      seq: Number(r.seq),
      tradeId: String(r.trade_id),
      payer: String(r.payer),
      consensusTs: String(r.consensus_ts),
      body: JSON.parse(String(r.body)),
    }));
  }

  recentMessages(topic: TopicName, limit: number): StoredMessage[] {
    return (this.db.prepare('SELECT * FROM messages WHERE topic = ? ORDER BY consensus_ts DESC LIMIT ?').all(topic, limit) as Row[]).map((r) => ({
      topic: r.topic as TopicName,
      seq: Number(r.seq),
      tradeId: String(r.trade_id),
      payer: String(r.payer),
      consensusTs: String(r.consensus_ts),
      body: JSON.parse(String(r.body)),
    }));
  }

  // ---- insurer quotes and policies ----

  saveQuote(q: QuoteRecord) {
    this.db
      .prepare(
        `INSERT INTO agent_quotes (agent, trade_id, buyer_id, group_key, decision, offers, trade_micro, trade_paise, reason, trace_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(agent, trade_id) DO UPDATE SET decision = excluded.decision, offers = excluded.offers, trade_micro = excluded.trade_micro,
           trade_paise = excluded.trade_paise, reason = excluded.reason, trace_hash = excluded.trace_hash, created_at = excluded.created_at`,
      )
      .run(q.agent, q.tradeId, q.buyerId ?? null, q.group, q.decision, JSON.stringify(q.offers), q.tradeMicro ?? null, q.tradePaise ?? null, q.reason, q.traceHash, q.createdAt);
  }

  quote(agent: InsurerKey, tradeId: string): QuoteRecord | undefined {
    const r = this.db.prepare('SELECT * FROM agent_quotes WHERE agent = ? AND trade_id = ?').get(agent, tradeId) as Row | undefined;
    return r && toQuote(r);
  }

  quotesOf(agent: InsurerKey, limit = 50): QuoteRecord[] {
    return (this.db.prepare('SELECT * FROM agent_quotes WHERE agent = ? ORDER BY created_at DESC LIMIT ?').all(agent, limit) as Row[]).map(toQuote);
  }

  /** Trades and claims this agent has seen for a buyer ID (its own record only). */
  buyerHistory(agent: InsurerKey, buyerId: string) {
    const quotes = this.db.prepare('SELECT decision, COUNT(*) AS n FROM agent_quotes WHERE agent = ? AND buyer_id = ? GROUP BY decision').all(agent, buyerId) as Row[];
    const policies = this.db.prepare('SELECT status, COUNT(*) AS n FROM policies WHERE agent = ? AND buyer_id = ? GROUP BY status').all(agent, buyerId) as Row[];
    const flagged = this.db.prepare('SELECT reason, at FROM flagged WHERE agent = ? AND buyer_id = ?').get(agent, buyerId) as Row | undefined;
    const count = (rows: Row[], key: string, value: string) => Number(rows.find((r) => r[key] === value)?.n ?? 0);
    return {
      quoted: count(quotes, 'decision', 'quote'),
      refused: count(quotes, 'decision', 'refuse'),
      policiesActive: count(policies, 'status', 'active'),
      policiesClosedWithoutClaim: count(policies, 'status', 'closed'),
      claims: count(policies, 'status', 'claimed'),
      flagged: flagged ? { reason: String(flagged.reason), at: String(flagged.at) } : undefined,
    };
  }

  /** Whether any insurer recorded a paid claim against this buyer ID. */
  /** This buyer's insured trades (any insurer), newest first, and whether a claim was paid on each. */
  tradesOfBuyer(buyerId: string, limit = 25): { tradeId: string; claimed: boolean }[] {
    const rows = this.db
      .prepare("SELECT trade_id, MAX(status = 'claimed') AS claimed, MAX(start_at) AS at FROM policies WHERE buyer_id = ? GROUP BY trade_id ORDER BY at DESC LIMIT ?")
      .all(buyerId, limit) as Row[];
    return rows.map((r) => ({ tradeId: String(r.trade_id), claimed: Number(r.claimed) === 1 }));
  }

  /** The private buyer ID an insurer recorded for a trade, if any. */
  buyerOfTrade(tradeId: string): string | undefined {
    const r = this.db.prepare('SELECT buyer_id FROM policies WHERE trade_id = ? AND buyer_id IS NOT NULL LIMIT 1').get(tradeId) as Row | undefined;
    return r ? String(r.buyer_id) : undefined;
  }

  anyClaimAgainst(buyerId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM policies WHERE buyer_id = ? AND status = 'claimed' LIMIT 1").get(buyerId);
  }

  savePolicy(p: PolicyRecord) {
    this.db
      .prepare(
        `INSERT INTO policies (agent, trade_id, buyer_id, group_key, cover_pct, trade_micro, trade_paise, cover_micro, share_bps, fee_bps,
           start_at, end_at, status, closed_at, held_paise)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(agent, trade_id) DO UPDATE SET status = excluded.status, closed_at = excluded.closed_at, held_paise = excluded.held_paise`,
      )
      .run(
        p.agent,
        p.tradeId,
        p.buyerId ?? null,
        p.group,
        p.coverPct,
        p.tradeMicro,
        p.tradePaise,
        p.coverMicro,
        p.shareBps,
        p.feeBps,
        p.startAt,
        p.endAt,
        p.status,
        p.closedAt ?? null,
        p.heldPaise ?? null,
      );
  }

  policy(agent: InsurerKey, tradeId: string): PolicyRecord | undefined {
    const r = this.db.prepare('SELECT * FROM policies WHERE agent = ? AND trade_id = ?').get(agent, tradeId) as Row | undefined;
    return r && toPolicy(r);
  }

  policiesOf(agent: InsurerKey): PolicyRecord[] {
    return (this.db.prepare('SELECT * FROM policies WHERE agent = ? ORDER BY start_at DESC').all(agent) as Row[]).map(toPolicy);
  }

  /** Cover this agent has promised on active policies, in micro-USDC. */
  reservedMicro(agent: InsurerKey): bigint {
    return this.policiesOf(agent)
      .filter((p) => p.status === 'active')
      .reduce((s, p) => s + (BigInt(p.coverMicro) * BigInt(p.shareBps)) / 10_000n, 0n);
  }

  /** Finished policies and paid claims per risk group: what learning uses. */
  groupRecord(agent: InsurerKey, group: GroupKey) {
    const r = this.db
      .prepare(
        `SELECT SUM(CASE WHEN status IN ('closed', 'claimed') THEN 1 ELSE 0 END) AS policies,
                SUM(CASE WHEN status = 'claimed' THEN 1 ELSE 0 END) AS claims
         FROM policies WHERE agent = ? AND group_key = ?`,
      )
      .get(agent, group) as Row;
    return { policies: Number(r.policies ?? 0), claims: Number(r.claims ?? 0) };
  }

  /** Paid claims, and how many of them held more than the trade amount: what the excess-hold learning uses. */
  excessRecord(agent: InsurerKey) {
    const rows = this.db.prepare("SELECT trade_paise, held_paise FROM policies WHERE agent = ? AND status = 'claimed' AND held_paise IS NOT NULL").all(agent) as Row[];
    return { claims: rows.length, beyondTrade: rows.filter((r) => BigInt(String(r.held_paise)) > BigInt(String(r.trade_paise))).length };
  }

  // ---- traces ----

  saveTrace(agent: string, tradeId: string, steps: unknown[], hash: string) {
    this.db
      .prepare(
        'INSERT INTO traces (agent, trade_id, steps, hash, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(agent, trade_id) DO UPDATE SET steps = excluded.steps, hash = excluded.hash, created_at = excluded.created_at',
      )
      .run(agent, tradeId, JSON.stringify(steps), hash, new Date().toISOString());
  }

  trace(agent: string, tradeId: string) {
    const r = this.db.prepare('SELECT * FROM traces WHERE agent = ? AND trade_id = ?').get(agent, tradeId) as Row | undefined;
    return r && { agent, tradeId, steps: JSON.parse(String(r.steps)) as unknown[], hash: String(r.hash), createdAt: String(r.created_at) };
  }

  // ---- x402 ----

  saveX402(p: { payer: string; payee: string; tradeId: string; amountMicro: string; txId?: string }) {
    this.db
      .prepare('INSERT INTO x402_payments (payer, payee, trade_id, amount_micro, tx_id, at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(p.payer, p.payee, p.tradeId, p.amountMicro, p.txId ?? null, new Date().toISOString());
  }

  /** Micro-USDC `payer` spent on x402 since `sinceIso`. */
  x402Spent(payer: string, sinceIso: string): bigint {
    const rows = this.db.prepare('SELECT amount_micro FROM x402_payments WHERE payer = ? AND at >= ?').all(payer, sinceIso) as Row[];
    return rows.reduce((s, r) => s + BigInt(String(r.amount_micro)), 0n);
  }

  x402Payments(limit = 50) {
    return (this.db.prepare('SELECT * FROM x402_payments ORDER BY id DESC LIMIT ?').all(limit) as Row[]).map((r) => ({
      payer: String(r.payer),
      payee: String(r.payee),
      tradeId: String(r.trade_id),
      amountMicro: String(r.amount_micro),
      txId: str(r.tx_id),
      at: String(r.at),
    }));
  }

  // ---- Vanguard's flagged buyers ----

  flag(agent: InsurerKey, buyerId: string, reason: string) {
    this.db
      .prepare('INSERT INTO flagged (agent, buyer_id, reason, at) VALUES (?, ?, ?, ?) ON CONFLICT(agent, buyer_id) DO UPDATE SET reason = excluded.reason, at = excluded.at')
      .run(agent, buyerId, reason, new Date().toISOString());
  }

  isFlagged(agent: InsurerKey, buyerId: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM flagged WHERE agent = ? AND buyer_id = ?').get(agent, buyerId);
  }

  // ---- approvals and pauses ----

  addApproval(a: { id: string; agent: string; tradeId: string; amountInr: number; reason: string }) {
    this.db
      .prepare("INSERT OR IGNORE INTO approvals (id, agent, trade_id, amount_inr, reason, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)")
      .run(a.id, a.agent, a.tradeId, a.amountInr, a.reason, new Date().toISOString());
  }

  approval(id: string) {
    const r = this.db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as Row | undefined;
    return r && toApproval(r);
  }

  approvalFor(agent: string, tradeId: string) {
    const r = this.db.prepare('SELECT * FROM approvals WHERE agent = ? AND trade_id = ?').get(agent, tradeId) as Row | undefined;
    return r && toApproval(r);
  }

  decideApproval(id: string, status: 'approved' | 'rejected') {
    this.db.prepare("UPDATE approvals SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'").run(status, new Date().toISOString(), id);
  }

  approvals(limit = 50) {
    return (this.db.prepare('SELECT * FROM approvals ORDER BY created_at DESC LIMIT ?').all(limit) as Row[]).map(toApproval);
  }

  pause(agent: string, untilMs: number, reason: string) {
    this.db.prepare('INSERT INTO pauses (agent, until, reason) VALUES (?, ?, ?) ON CONFLICT(agent) DO UPDATE SET until = excluded.until, reason = excluded.reason').run(agent, untilMs, reason);
  }

  pausedUntil(agent: string): { until: number; reason: string } | undefined {
    const r = this.db.prepare('SELECT until, reason FROM pauses WHERE agent = ?').get(agent) as Row | undefined;
    return r && Number(r.until) > Date.now() ? { until: Number(r.until), reason: String(r.reason) } : undefined;
  }

  // ---- buyer, seller and recovery workflows ----

  saveWorkflow<T>(role: WorkflowRole, tradeId: string, state: T) {
    this.db
      .prepare('INSERT INTO workflows (role, trade_id, state, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(role, trade_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at')
      .run(role, tradeId, JSON.stringify(state), new Date().toISOString());
  }

  workflow<T>(role: WorkflowRole, tradeId: string): T | undefined {
    const r = this.db.prepare('SELECT state FROM workflows WHERE role = ? AND trade_id = ?').get(role, tradeId) as Row | undefined;
    return r ? (JSON.parse(String(r.state)) as T) : undefined;
  }

  workflows<T>(role: WorkflowRole): T[] {
    return (this.db.prepare('SELECT state FROM workflows WHERE role = ? ORDER BY updated_at DESC').all(role) as Row[]).map((r) => JSON.parse(String(r.state)) as T);
  }
}

function toQuote(r: Row): QuoteRecord {
  return {
    agent: r.agent as InsurerKey,
    tradeId: String(r.trade_id),
    buyerId: str(r.buyer_id),
    group: r.group_key as GroupKey,
    decision: r.decision as 'quote' | 'refuse',
    offers: JSON.parse(String(r.offers)) as QuoteOffer[],
    tradeMicro: str(r.trade_micro),
    tradePaise: str(r.trade_paise),
    reason: String(r.reason),
    traceHash: String(r.trace_hash),
    createdAt: String(r.created_at),
  };
}

function toPolicy(r: Row): PolicyRecord {
  return {
    agent: r.agent as InsurerKey,
    tradeId: String(r.trade_id),
    buyerId: str(r.buyer_id),
    group: r.group_key as GroupKey,
    coverPct: Number(r.cover_pct),
    tradeMicro: String(r.trade_micro),
    tradePaise: String(r.trade_paise),
    coverMicro: String(r.cover_micro),
    shareBps: Number(r.share_bps),
    feeBps: Number(r.fee_bps),
    startAt: Number(r.start_at),
    endAt: Number(r.end_at),
    status: r.status as PolicyRecord['status'],
    closedAt: num(r.closed_at),
    heldPaise: str(r.held_paise),
  };
}

function toApproval(r: Row) {
  return {
    id: String(r.id),
    agent: String(r.agent),
    tradeId: String(r.trade_id),
    amountInr: Number(r.amount_inr),
    reason: String(r.reason),
    status: String(r.status) as 'pending' | 'approved' | 'rejected',
    createdAt: String(r.created_at),
    decidedAt: str(r.decided_at),
  };
}
