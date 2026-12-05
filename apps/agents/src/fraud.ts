// Vanguard's fraud check: a score for the rented-mule pattern (money arriving in a burst after a quiet fortnight)
// from the signed risk numbers, plus Vanguard's own list of flagged buyers. Vanguard runs it for itself and sells it
// to other agents over x402 (paid in testnet USDC through the Blocky402 facilitator); Alpha buys it.

import { HTTPFacilitatorClient } from '@x402/core/server';
import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { wrapFetchWithPayment, x402Client, x402HTTPClient } from '@x402/fetch';
import { createClientHederaSigner, PrivateKey } from '@x402/hedera';
import { ExactHederaScheme as ClientScheme } from '@x402/hedera/exact/client';
import { ExactHederaScheme as ServerScheme } from '@x402/hedera/exact/server';
import express from 'express';
import type { Config, Pricing } from './config.js';
import { verifyPass, verifyRisk, type EvidenceClient } from './evidence.js';
import { rawHex } from './keys.js';
import type { Signals } from './messages.js';
import type { Matcher } from './matching.js';
import type { Store } from './store.js';

export interface FraudResult {
  pattern: 'flagged' | 'burst_after_quiet' | 'elevated' | 'none' | 'unknown';
  /** 0 (clean) to 100 (certain pattern). */
  score: number;
  basis: string;
}

/** The score itself: pure, from signed numbers and the flagged list only. */
export function fraudScore(s: Signals, flagged: boolean, p: Pick<Pricing, 'muleBurstSharePct' | 'muleQuietDays' | 'settledMinMultiple'>): FraudResult {
  if (flagged) return { pattern: 'flagged', score: 100, basis: 'buyer flagged after an earlier claim or pattern' };
  if (!s.risk) return { pattern: 'unknown', score: s.salary ? 10 : 40, basis: 'no risk numbers signed; salary only' };
  const { burstSharePct, quietDays, balanceMultiple } = s.risk;
  let score = Math.round(burstSharePct * (quietDays / 14));
  if (!s.salary) score += 10;
  if (balanceMultiple < p.settledMinMultiple) score += 10;
  if (s.ageVerified) score -= 10;
  score = Math.max(0, Math.min(100, score));
  const burstAfterQuiet = burstSharePct >= p.muleBurstSharePct && quietDays >= p.muleQuietDays;
  return {
    pattern: burstAfterQuiet ? 'burst_after_quiet' : score >= 50 ? 'elevated' : 'none',
    score,
    basis: `${burstSharePct}% of balance arrived in 3 days after ${quietDays} quiet days; salary ${s.salary ? 'shown' : 'not shown'}`,
  };
}

/** "$0.01" → 10000 (micro-USDC, 6 decimals). */
export const usdToMicro = (price: string) => BigInt(Math.round(Number(price.replace(/[$\s]/g, '')) * 1_000_000));

/** Vanguard's paid endpoint: POST /fraud-check { tradeId } behind x402. */
export function fraudServer(d: { cfg: Config; store: Store; evidence: EvidenceClient; log: (line: string) => void; matcher?: Pick<Matcher, 'get' | 'markFeePaid'> }) {
  const { cfg } = d;
  const persona = cfg.insurers.vanguard;
  if (!persona.fraudCheckPriceUsd) throw new Error('config: vanguard.fraudCheckPriceUsd is required to sell the fraud check');
  const network = `hedera:${cfg.network}` as const;
  const resource = new x402ResourceServer(new HTTPFacilitatorClient({ url: cfg.facilitatorUrl })).register(
    network,
    new ServerScheme({ defaultAssets: { [network]: { asset: cfg.usdcTokenId, decimals: 6 } } }),
  );

  const app = express();
  app.use(express.json());
  app.get('/health', (_req, res) => void res.json({ ok: true }));
  const matching = d.matcher && cfg.matchingFeeAccount ? { matcher: d.matcher, payTo: cfg.matchingFeeAccount } : undefined;
  // The auto-match checks the listing before any payment is asked for.
  app.post('/auto-match', (req, res, next) => {
    if (!matching) return void res.status(503).json({ error: { code: 'MATCHING_FEE_OFF' } });
    const listingId = typeof req.body?.listingId === 'string' ? req.body.listingId : '';
    const l = /^[A-Za-z0-9_-]{1,64}$/.test(listingId) ? matching.matcher.get(listingId) : undefined;
    if (!l) return void res.status(404).json({ error: { code: 'UNKNOWN_LISTING' } });
    if (l.status !== 'listed' || l.autoMatch) return void res.status(409).json({ error: { code: 'NOT_OPEN', message: l.autoMatch ? 'fee already paid' : `listing is ${l.status}` } });
    next();
  });
  app.use(
    paymentMiddleware(
      {
        ...(matching
          ? {
              'POST /auto-match': {
                accepts: { scheme: 'exact' as const, price: cfg.matching.feeUsd, network, payTo: matching.payTo },
                description: 'Taint Zero matching agent: find a seller for one listed buyer and start the trade',
                mimeType: 'application/json',
              },
            }
          : {}),
        'POST /fraud-check': {
          accepts: { scheme: 'exact', price: persona.fraudCheckPriceUsd, network, payTo: cfg.accounts.vanguard.id },
          description: "Vanguard's fraud check for one Taint Zero trade",
          mimeType: 'application/json',
        },
      },
      resource,
    ),
  );
  app.post('/auto-match', async (req, res) => {
    try {
      const l = await matching!.matcher.markFeePaid(req.body.listingId, {});
      res.json({ listingId: l.listingId, autoMatch: l.autoMatch });
    } catch (err) {
      res.status(409).json({ error: { code: 'NOT_OPEN', message: (err as Error).message } });
    }
  });
  app.post('/fraud-check', async (req, res) => {
    const tradeId = typeof req.body?.tradeId === 'string' ? req.body.tradeId : '';
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(tradeId)) return void res.status(400).json({ error: { code: 'BAD_TRADE_ID' } });
    try {
      const info = await d.evidence.attester();
      const ev = await d.evidence.trade(tradeId);
      const pass = verifyPass(info, tradeId, ev?.pass?.attestation);
      if (!pass.ok) return void res.status(422).json({ error: { code: 'NO_VALID_PROOF', message: pass.reason } });
      const risk = verifyRisk(info, tradeId, pass.value, ev?.pass?.riskFeatures);
      if (!risk.ok) return void res.status(422).json({ error: { code: 'BAD_RISK_NUMBERS', message: risk.reason } });
      const s = pass.value.statement;
      const signals: Signals = {
        salary: s.salary,
        ageVerified: s.ageVerified,
        risk: risk.value && {
          balanceMultiple: risk.value.statement.balanceMultiple,
          burstSharePct: risk.value.statement.burstSharePct,
          quietDays: risk.value.statement.quietDays,
        },
      };
      const result = fraudScore(signals, d.store.isFlagged('vanguard', s.buyerId), cfg.pricing);
      d.log(`[vanguard] sold fraud check for ${tradeId}: ${result.pattern} (${result.score})`);
      res.json({ tradeId, seller: 'vanguard', ...result });
    } catch (err) {
      d.log(`[vanguard] fraud check for ${tradeId} failed: ${(err as Error).message}`);
      res.status(502).json({ error: { code: 'EVIDENCE_UNAVAILABLE' } });
    }
  });
  return app;
}

/** The buyer agent's side of the matching fee: pays the x402 server's POST /auto-match from the buyer's account. */
export class MatchingFeePayer {
  private readonly fetchPaid: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  private readonly http: x402HTTPClient;

  constructor(
    private readonly cfg: Config,
    private readonly store: Store,
  ) {
    const buyer = cfg.accounts.buyer;
    const network = `hedera:${cfg.network}` as const;
    const signer = createClientHederaSigner(buyer.id, PrivateKey.fromStringECDSA(rawHex(buyer.key)), { network });
    const client = new x402Client()
      .register('hedera:*', new ClientScheme(signer))
      .setSpendControls({ allowedAssets: [{ network, asset: cfg.usdcTokenId, maxAmountPerPayment: usdToMicro(cfg.matching.feeUsd).toString() }] });
    this.fetchPaid = wrapFetchWithPayment(fetch, client);
    this.http = new x402HTTPClient(client);
  }

  async pay(listingId: string): Promise<{ transaction?: string; priceMicro: string }> {
    const res = await this.fetchPaid(`${this.cfg.fraudCheckUrl}/auto-match`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ listingId }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`auto-match returned ${res.status}`);
    let transaction: string | undefined;
    try {
      transaction = this.http.getPaymentSettleResponse((n) => res.headers.get(n)).transaction || undefined;
    } catch {
      transaction = undefined;
    }
    const priceMicro = usdToMicro(this.cfg.matching.feeUsd).toString();
    this.store.saveX402({ payer: this.cfg.accounts.buyer.id, payee: this.cfg.matchingFeeAccount ?? '', tradeId: listingId, amountMicro: priceMicro, txId: transaction });
    return { transaction, priceMicro };
  }
}

/** Alpha's side: pays Vanguard through x402 and returns the result with the settlement transaction. */
export class FraudCheckBuyer {
  private readonly pay: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  private readonly http: x402HTTPClient;

  constructor(
    private readonly cfg: Config,
    private readonly store: Store,
  ) {
    const alpha = cfg.accounts.alpha;
    const network = `hedera:${cfg.network}` as const;
    const signer = createClientHederaSigner(alpha.id, PrivateKey.fromStringECDSA(rawHex(alpha.key)), { network });
    const capMicro = usdToMicro(cfg.insurers.vanguard.fraudCheckPriceUsd ?? '$0.01');
    const client = new x402Client()
      .register('hedera:*', new ClientScheme(signer))
      .setSpendControls({ allowedAssets: [{ network, asset: cfg.usdcTokenId, maxAmountPerPayment: capMicro.toString() }] });
    this.pay = wrapFetchWithPayment(fetch, client);
    this.http = new x402HTTPClient(client);
  }

  /** Micro-USDC Alpha may still spend today (UTC day) under its daily cap. */
  remainingTodayMicro(): bigint {
    const cap = usdToMicro(String(this.cfg.insurers.alpha.fraudCheckDailyCapUsd ?? 0));
    const since = new Date(new Date().toISOString().slice(0, 10)).toISOString();
    return cap - this.store.x402Spent(this.cfg.accounts.alpha.id, since);
  }

  async buy(tradeId: string): Promise<{ result: FraudResult; transaction?: string; priceMicro: string }> {
    const priceMicro = usdToMicro(this.cfg.insurers.vanguard.fraudCheckPriceUsd ?? '$0.01');
    if (this.remainingTodayMicro() < priceMicro) throw new Error('daily fraud-check budget used up');
    const res = await this.pay(`${this.cfg.fraudCheckUrl}/fraud-check`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tradeId }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`fraud check returned ${res.status}`);
    const body = (await res.json()) as FraudResult;
    let transaction: string | undefined;
    try {
      transaction = this.http.getPaymentSettleResponse((n) => res.headers.get(n)).transaction || undefined;
    } catch {
      transaction = undefined;
    }
    this.store.saveX402({ payer: this.cfg.accounts.alpha.id, payee: this.cfg.accounts.vanguard.id, tradeId, amountMicro: priceMicro.toString(), txId: transaction });
    return { result: { pattern: body.pattern, score: body.score, basis: body.basis }, transaction, priceMicro: priceMicro.toString() };
  }
}
