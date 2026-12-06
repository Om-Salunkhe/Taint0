// Proof sessions and trade results, persisted to one JSON file so a restart doesn't drop sessions in progress.
// Holds no bank values: session records, the inputs the caller sent, and the attester's hashes and yes/no results.
// Swap this file for a database when the service runs on more than one instance.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { MatchData } from './attester.js';
import type { CheckId, CheckInput } from './checks.js';
import { env } from './env.js';
import type { Attestation, EvidenceProof, HoldAttestation, ReclaimLink, RiskFeaturesAttestation, RuleResult, WalletPass } from './types.js';

export interface TradeState {
  tradeId: string;
  amountInr: number;
  buyerName?: string;
  /** Latest finished result per check, with the match data the UPI match needs (server-only). */
  results: Partial<
    Record<
      CheckId,
      {
        proofId: string;
        pass: boolean;
        attestation: Attestation;
        match: MatchData;
        riskFeatures?: RiskFeaturesAttestation;
        hold?: HoldAttestation;
        walletPass?: WalletPass;
        reclaim?: ReclaimLink;
      }
    >
  >;
  payment?: { pass: boolean; rules: RuleResult[]; attestation: Attestation; reclaim?: ReclaimLink };
}

interface Saved {
  proofs: [string, EvidenceProof][];
  inputs: [string, CheckInput][];
  trades: [string, TradeState][];
}

function load(): Saved {
  try {
    return JSON.parse(readFileSync(env.dataFile, 'utf8'));
  } catch {
    return { proofs: [], inputs: [], trades: [] };
  }
}

const saved = load();
const proofs = new Map(saved.proofs);
/** Server-only: the inputs the attester needs. Dropped once the result is evaluated. */
const inputs = new Map(saved.inputs);
const trades = new Map(saved.trades);

function save() {
  mkdirSync(dirname(env.dataFile), { recursive: true });
  writeFileSync(env.dataFile, JSON.stringify({ proofs: [...proofs], inputs: [...inputs], trades: [...trades] } satisfies Saved, null, 1));
}

// ---- change notification for long polls ----

const waiters = new Map<string, Set<() => void>>();

/** Resolves on the next change to proof `id`, or after `timeoutMs`. */
export function waitForChange(id: string, timeoutMs: number) {
  return new Promise<void>((resolve) => {
    const set = waiters.get(id) ?? new Set();
    waiters.set(id, set);
    const wake = () => {
      clearTimeout(timer);
      set.delete(wake);
      resolve();
    };
    const timer = setTimeout(wake, timeoutMs);
    set.add(wake);
  });
}

function notify(id: string) {
  waiters.get(id)?.forEach((wake) => wake());
  waiters.delete(id);
}

// ---- proofs ----

export function createProof(check: CheckId, input: CheckInput, session: { id: string; verificationUrl: string }): EvidenceProof {
  const now = new Date().toISOString();
  const p: EvidenceProof = {
    id: session.id,
    tradeId: input.tradeId,
    check,
    status: 'pending',
    verificationUrl: session.verificationUrl,
    createdAt: now,
    updatedAt: now,
  };
  proofs.set(p.id, p);
  inputs.set(p.id, input);
  save();
  return p;
}

export const getProof = (id: string) => proofs.get(id);
export const getInput = (id: string) => inputs.get(id);

/** Applies `patch`, bumps `updatedAt`, persists, and wakes pending long polls. */
export function updateProof(p: EvidenceProof, patch: Partial<EvidenceProof>) {
  Object.assign(p, patch, { updatedAt: new Date().toISOString() });
  save();
  notify(p.id);
}

export function dropInput(id: string) {
  inputs.delete(id);
  save();
}

// ---- trades ----

export const getTrade = (tradeId: string) => trades.get(tradeId);
export const allTrades = () => [...trades.values()];

/** Returns the trade, creating it on first use. The amount is fixed by the first proof of the trade. */
export function upsertTrade(tradeId: string, amountInr: number, buyerName?: string): TradeState {
  let t = trades.get(tradeId);
  if (!t) {
    t = { tradeId, amountInr, buyerName, results: {} };
    trades.set(tradeId, t);
    save();
  }
  return t;
}

export function saveTrade() {
  save();
}
