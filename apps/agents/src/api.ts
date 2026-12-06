// HTTP API for the web app and scripts/run-trade.ts. Binds to API_HOST (127.0.0.1 by default). It starts proofs,
// moves money and approves things, so it only listens beyond this machine when API_TOKEN is set, and then every route
// except /health needs it. Call it from a server, never from a browser, which would reveal the token.

import { createHash, timingSafeEqual } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { Buyer } from './buyer.js';
import { INSURERS, type Config, type InsurerKey } from './config.js';
import type { EnsDirectory } from './ens.js';
import { EvidenceError } from './evidence.js';
import { hashscan } from './hedera.js';
import type { Insurer } from './insurer.js';
import type { MatchingFeePayer } from './fraud.js';
import { letterAccessError } from './letter.js';
import { publicListing, type Listing, type Matcher } from './matching.js';
import type { RecoveryCase } from './recovery.js';
import type { DecisionMsg, EvidenceMsg, QuoteMsg, RequestMsg } from './messages.js';
import type { Pools } from './pools.js';
import type { Recovery } from './recovery.js';
import type { Seller } from './seller.js';
import type { Store } from './store.js';
import { payeeOf, upiId, upiName, upiPaymentUri } from './upi.js';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const digest = (s: string) => createHash('sha256').update(s).digest();

const tradeIdParam = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const utr = z.string().regex(/^\d{12}$/, 'UTR is the 12-digit UPI reference');

const StartTrade = z.object({
  amountInr: z.number().positive().max(10_000_000),
  amountUsdc: z.number().positive().max(1_000_000),
  coverHours: z.number().positive().max(24 * 365),
  buyerName: z.string().trim().min(1).max(120).optional(),
  /** The seller's chosen cover level; the seller's rule decides when left out. */
  coverPct: z.number().int().positive().optional(),
  /** The insurer the seller wants to lead the cover; the others fill the rest. Cheapest first when left out. */
  leadInsurer: z.enum(INSURERS).optional(),
  /** Where the buyer pays: the seller's own UPI ID, and the name UPI apps show. Only the payment QR code carries them. */
  sellerUpiId: upiId,
  sellerUpiName: upiName.optional(),
});
/** The seller's UPI ID on the matching routes: optional, so a trade from them may have no payment QR code. */
const SellerUpi = { sellerUpiId: upiId.optional(), sellerUpiName: upiName.optional() };

const wallet = z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'expected a 0x wallet address');
const NewListing = z.object({
  amountInr: z.number().positive().max(10_000_000),
  pricePaisePerUsdc: z.number().int().positive(),
  /** The buyer's own wallet; the buyer agent's wallet when left out. */
  buyerWallet: wallet.optional(),
  notifyUrl: z.string().url().max(300).optional(),
});
const FromMatch = z.object({ amountUsdc: z.number().positive().max(1_000_000), coverHours: z.number().positive().max(24 * 365), coverPct: z.number().int().positive().optional(), leadInsurer: z.enum(INSURERS).optional(), ...SellerUpi });
const NewOffer = z.object({ amountUsdc: z.number().positive().max(1_000_000), coverHours: z.number().positive().max(24 * 365), coverPct: z.number().int().positive().default(100), ...SellerUpi });
const Decision = z.object({ approvedBy: z.string().trim().min(1).max(80), reason: z.string().trim().min(10).max(500) });
const LetterAccess = z.object({ signedAt: z.string().max(40), signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/) });

/** A recovery case without the dispute letter: only the seller's wallet sees that (POST /recovery/:id/letter). */
const withoutLetter = (c: RecoveryCase | undefined) => {
  if (!c) return c;
  const { letter, ...rest } = c;
  return { ...rest, letterReady: !!letter };
};
const MatchQuery = z.object({
  amountUsdc: z.coerce.number().positive().max(1_000_000),
  coverPct: z.coerce.number().int().positive().default(100),
  coverHours: z.coerce.number().positive().max(24 * 365),
});

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

const json = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x)));

export function apiServer(d: {
  cfg: Config;
  store: Store;
  buyer: Buyer;
  seller: Seller;
  insurers: Record<InsurerKey, Insurer>;
  recovery: Recovery;
  pools: Pools;
  matcher: Matcher;
  /** The buyer agent's x402 payer for the matching fee; absent when no fee account is set. */
  feePayer?: MatchingFeePayer;
  /** ENS identities; absent when ENS_ROOT is not set. */
  ens?: EnsDirectory;
}) {
  const { cfg, store } = d;
  if (!cfg.apiToken && !LOCAL_HOSTS.has(cfg.apiHost)) throw new Error(`Set API_TOKEN: API_HOST ${cfg.apiHost} is reachable from outside this machine`);
  const app = express();
  app.use(express.json({ limit: '32kb' }));
  const wrap =
    (fn: (req: Request, res: Response) => Promise<unknown> | unknown) =>
    (req: Request, res: Response, next: NextFunction) =>
      Promise.resolve(fn(req, res))
        .then((body) => (res.headersSent ? undefined : res.json(json(body))))
        .catch(next);
  const parse = <T>(schema: z.ZodType<T>, v: unknown): T => {
    const r = schema.safeParse(v);
    if (!r.success) throw new HttpError(400, 'BAD_REQUEST', z.prettifyError(r.error));
    return r.data;
  };
  const id = (req: Request) => parse(tradeIdParam, req.params.id);
  /** A step asked for in the wrong state (e.g. repay before a claim) is a 409, not a server error. */
  const step = async <T>(p: Promise<T>): Promise<T> => {
    try {
      return await p;
    } catch (err) {
      if (err instanceof HttpError || err instanceof EvidenceError) throw err;
      throw new HttpError(409, 'CONFLICT', (err as Error).message);
    }
  };

  app.get('/health', (_req, res) => void res.json({ ok: true }));

  // Everything below needs the token, when one is set.
  const expected = cfg.apiToken ? digest(`Bearer ${cfg.apiToken}`) : undefined;
  app.use((req, res, next) => {
    if (!expected || timingSafeEqual(digest(req.headers.authorization ?? ''), expected)) return next();
    res.status(401).json({ error: { code: 'UNAUTHORIZED' } });
  });

  // The agents' ENS identities, verified live (owned accounts, ERC-8004 link, status). Public data only.
  app.get(
    '/ens',
    wrap(async (req) => {
      if (!d.ens) throw new HttpError(404, 'NOT_FOUND', 'ENS is not configured (ENS_ROOT)');
      const fresh = req.query.fresh === '1';
      const insurers = await d.ens.insurers();
      const names = [...new Set([...insurers, ...['recovery', 'seller', 'buyer'].map((l) => `${l}.${d.ens!.root}`)])];
      const agents = await Promise.all(
        names.map(async (name) => {
          const identity = await d.ens!.identity(name, fresh);
          const quoteSigner = insurers.includes(name) && identity.hederaAddress ? await d.ens!.verifySigner(name, identity.hederaAddress) : undefined;
          return { ...identity, insurer: insurers.includes(name), ...(insurers.includes(name) && { maySignQuotes: !quoteSigner, ...(quoteSigner && { quoteSignerReason: quoteSigner }) }) };
        }),
      );
      return { root: d.ens.root, network: 'sepolia', chainId: 11155111, insurers, agents };
    }),
  );

  app.post(
    '/trades',
    wrap(async (req) => {
      const { coverPct, leadInsurer, sellerUpiId, sellerUpiName, ...trade } = parse(StartTrade, req.body);
      if (coverPct && !cfg.pricing.coverTiers.includes(coverPct)) throw new HttpError(400, 'BAD_REQUEST', `coverPct must be one of ${cfg.pricing.coverTiers.join(', ')}`);
      const started = await d.buyer.startTrade(trade);
      d.seller.setPayee(started.tradeId, { vpa: sellerUpiId, ...(sellerUpiName ? { name: sellerUpiName } : {}) });
      if (coverPct) d.seller.setCoverChoice(started.tradeId, coverPct);
      if (leadInsurer) d.seller.setLeadInsurer(started.tradeId, leadInsurer);
      return started;
    }),
  );

  // The matching agent's directory. The buyer ID stays private.
  app.post(
    '/listings',
    wrap((req) => {
      const l = parse(NewListing, req.body);
      return step(d.matcher.register({ ...l, buyerWallet: l.buyerWallet ?? d.buyer.wallet }));
    }),
  );
  // The buyer agent pays the matching fee (x402) for a listing in its own wallet; the agent then finds a seller.
  // Other buyers pay at the x402 server's POST /auto-match themselves.
  app.post(
    '/listings/:id/auto-match',
    wrap(async (req) => {
      const l = d.matcher.get(id(req));
      if (!l) throw new HttpError(404, 'NOT_FOUND');
      if (!d.feePayer) throw new HttpError(503, 'MATCHING_FEE_OFF', 'Set MATCHING_FEE_ACCOUNT to turn on the paid auto-match');
      if (l.buyerWallet.toLowerCase() !== d.buyer.wallet.toLowerCase()) throw new HttpError(409, 'NOT_AGENT_WALLET', 'This buyer pays the fee at POST /auto-match on the x402 server');
      if (l.status !== 'listed') throw new HttpError(409, 'CONFLICT', `listing is ${l.status}`);
      const paid = await step(d.feePayer.pay(l.listingId));
      return { ...publicListing(d.matcher.get(l.listingId)!), payment: paid };
    }),
  );
  app.get(
    '/listings/:id',
    wrap((req) => {
      const l = d.matcher.get(id(req));
      if (!l) throw new HttpError(404, 'NOT_FOUND');
      return publicListing(l);
    }),
  );
  // Every listing, newest first, without the private buyer ID.
  app.get(
    '/listings',
    wrap(() =>
      store
        .workflows<Listing>('listing')
        .map(({ buyerId: _private, ...shown }) => shown)
        .sort((a, b) => b.listingId.localeCompare(a.listingId)),
    ),
  );

  app.get(
    '/matches',
    wrap((req) => {
      const q = parse(MatchQuery, req.query);
      return d.matcher.matches({ amountUsdc: q.amountUsdc, coverPct: q.coverPct, coverSeconds: Math.round(q.coverHours * 3600) });
    }),
  );
  // The seller picks a matched buyer: the trade starts with the buyer's own wallet, and the buyer is notified.
  app.post(
    '/matches/:id/trade',
    wrap((req) => {
      const { sellerUpiId, sellerUpiName, ...sale } = parse(FromMatch, req.body);
      return step(d.matcher.startFromMatch(id(req), { ...sale, payee: payeeOf({ sellerUpiId, sellerUpiName }) }));
    }),
  );
  // Seller offers for the auto-match: amount and cover only; the agent finds the buyer and the rate.
  app.post(
    '/offers',
    wrap((req) => {
      const { sellerUpiId, sellerUpiName, ...offer } = parse(NewOffer, req.body);
      return step(d.matcher.addOffer({ ...offer, payee: payeeOf({ sellerUpiId, sellerUpiName }) }));
    }),
  );
  app.get(
    '/offers',
    wrap(() => d.matcher.offers()),
  );
  app.post(
    '/offers/:id/withdraw',
    wrap((req) => step(Promise.resolve().then(() => d.matcher.withdrawOffer(id(req))))),
  );

  app.get(
    '/trades',
    wrap(() => ({
      buyer: store.workflows('buyer'),
      seller: store.workflows('seller'),
    })),
  );

  app.get(
    '/trades/:id',
    wrap((req) => {
      const tradeId = id(req);
      const buyer = d.buyer.get(tradeId);
      const seller = d.seller.get(tradeId);
      if (!buyer && !seller) throw new HttpError(404, 'NOT_FOUND');
      // The QR code's link to the seller's UPI ID for this trade, while the buyer still has to pay.
      const paying = seller && (seller.phase === 'insured' || seller.phase === 'payment_proving');
      const payee = paying ? d.seller.payee(tradeId) : undefined;
      const upiUri = seller && payee ? upiPaymentUri({ ...payee, amountPaise: seller.request.amountPaise, tradeId }) : undefined;
      return {
        tradeId,
        buyer,
        seller,
        upiUri,
        request: store.messages('requests', tradeId).map((m) => ({ seq: m.seq, consensusTs: m.consensusTs, ...(m.body as RequestMsg) })),
        quotes: store.messages('quotes', tradeId).map((m) => ({ seq: m.seq, consensusTs: m.consensusTs, ...(m.body as QuoteMsg) })),
        decision: store.messages('decisions', tradeId).map((m) => ({ seq: m.seq, consensusTs: m.consensusTs, ...(m.body as DecisionMsg) })),
        evidence: store.messages('evidence', tradeId).map((m) => ({ seq: m.seq, consensusTs: m.consensusTs, ...(m.body as EvidenceMsg) })),
        recovery: withoutLetter(d.recovery.get(tradeId)),
        traces: Object.fromEntries(INSURERS.map((k) => [k, store.trace(k, tradeId)?.hash]).filter(([, h]) => h)),
        links: Object.fromEntries(Object.entries(cfg.topics).map(([k, t]) => [k, hashscan(cfg.network, 'topic', t)])),
      };
    }),
  );

  app.post(
    '/trades/:id/buyer-payment',
    wrap((req) => d.buyer.startPayment(id(req), req.body?.utr === undefined ? undefined : parse(utr, req.body.utr))),
  );
  // Picks up a payment match the evidence service made outside a running proof, posts it and releases the USDC.
  app.post(
    '/trades/:id/sync-payment',
    wrap((req) => d.seller.syncPayment(id(req))),
  );
  // The buyer says the UPI payment is sent; the seller's bank proof then decides.
  app.post(
    '/trades/:id/buyer-sent',
    wrap((req) => d.buyer.markSent(id(req))),
  );
  app.post(
    '/trades/:id/seller-payment',
    wrap((req) => d.seller.startPaymentProof(id(req), req.body?.utr === undefined ? undefined : parse(utr, req.body.utr))),
  );
  app.post(
    '/trades/:id/hold',
    wrap((req) => d.seller.startHoldProof(id(req), parse(utr, req.body?.utr))),
  );
  // Changes the seller's cover choice before the decision (or before deciding again with /requote).
  app.post(
    '/trades/:id/cover',
    wrap((req) => step(Promise.resolve().then(() => d.seller.setCoverChoice(id(req), parse(z.number().int().positive(), req.body?.coverPct))))),
  );
  app.post(
    '/trades/:id/seller-approve',
    wrap((req) => d.seller.approve(id(req))),
  );
  app.post(
    '/trades/:id/requote',
    wrap((req) => d.seller.decide(id(req), { late: true })),
  );
  // Retries the claim on a proven hold (e.g. once the contracts exist).
  app.post(
    '/trades/:id/claim',
    wrap((req) => step(d.seller.claim(id(req)))),
  );
  // Repays what the claim paid, after the hold is lifted.
  app.post(
    '/trades/:id/repay',
    wrap((req) => step(d.seller.repay(id(req)))),
  );

  app.get(
    '/agents',
    wrap(async () => {
      const insurers = await Promise.all(
        INSURERS.map(async (k) => {
          const ins = d.insurers[k];
          const p = cfg.insurers[k];
          let pool: unknown;
          try {
            const v = await d.pools.view(k);
            pool = { ...v, balanceUsdc: Number(v.balanceMicro) / 1e6, promisedUsdc: Number(v.reservedMicro) / 1e6 };
          } catch (err) {
            pool = { error: (err as Error).message };
          }
          return {
            key: k,
            name: p.name,
            ens: p.ens,
            style: p.style,
            account: cfg.accounts[k].id,
            accountLink: hashscan(cfg.network, 'account', cfg.accounts[k].id),
            settings: { marginBps: p.marginBps, rCap: p.rCap, bandPct: p.bandPct, groups: p.groups, stopLinePct: p.stopLinePct, fraudCheck: p.fraudCheck },
            pool,
            paused: store.pausedUntil(k),
            scorecard: ins.scorecard(),
            recentQuotes: store.quotesOf(k, 20).map(({ buyerId: _private, ...q }) => q),
          };
        }),
      );
      return {
        model: cfg.insurerModel,
        insurers,
        x402: store.x402Payments(30),
        approvals: store.approvals(30),
        topics: Object.fromEntries(Object.entries(cfg.topics).map(([k, t]) => [k, { id: t, link: hashscan(cfg.network, 'topic', t) }])),
        contracts: { ready: !!(cfg.contracts.escrow && cfg.contracts.policyManager) },
      };
    }),
  );

  // The settings in config/agents.json a trade form needs: cover levels, the seller's rules, the buyer lock by risk
  // group and each insurer's terms. Contract values (cover length range, pool caps, balances, debt) are not here: the
  // web app reads those from the contracts themselves.
  app.get(
    '/config',
    wrap(() => ({
      network: cfg.network,
      chainId: cfg.chainId,
      token: { symbol: 'USDC', tokenId: cfg.usdcTokenId, decimals: 6 },
      contractsReady: !!(cfg.contracts.escrow && cfg.contracts.policyManager),
      coverLevels: cfg.pricing.coverTiers,
      /** The price grows for cover longer than this. */
      durationBaseDays: cfg.pricing.durationBaseDays,
      quoteWindowSeconds: cfg.quoteWindowSeconds,
      seller: cfg.seller,
      escrow: cfg.escrow,
      feeBps: { floor: cfg.pricing.feeFloorBps, cap: cfg.pricing.feeCapBps },
      lockBpsByGroup: cfg.pricing.lockBpsByGroup,
      groups: cfg.pricing.groups,
      insurers: INSURERS.map((k) => {
        const p = cfg.insurers[k];
        return {
          key: k,
          name: p.name,
          ens: p.ens,
          style: p.style,
          groups: p.groups,
          tiersByGroup: p.tiersByGroup,
          stopLinePct: p.stopLinePct,
          perTradeLimitInr: p.perTradeLimitInr,
          approvalAboveInr: p.approvalAboveInr,
        };
      }),
      recovery: cfg.recovery,
      models: { insurer: cfg.insurerModel, recovery: cfg.recoveryModel },
      /** The bounds `POST /trades` accepts. */
      tradeLimits: { maxAmountInr: 10_000_000, maxAmountUsdc: 1_000_000, maxCoverHours: 24 * 365 },
    })),
  );

  // Who the buyer and seller agents are on Hedera. Balances, debt and the buyer lock's credit live in the contracts;
  // the web app reads them there.
  app.get(
    '/accounts',
    wrap(() => {
      const account = (id: string, evmAddress: string) => ({ accountId: id, evmAddress, link: hashscan(cfg.network, 'account', id) });
      return {
        buyer: account(cfg.accounts.buyer.id, d.buyer.wallet),
        seller: account(cfg.accounts.seller.id, d.seller.wallet),
      };
    }),
  );

  app.get(
    '/traces/:agent/:id',
    wrap((req) => {
      const agent = parse(z.enum(INSURERS), req.params.agent);
      const t = store.trace(agent, id(req));
      if (!t) throw new HttpError(404, 'NOT_FOUND');
      return t;
    }),
  );

  app.post(
    '/approvals/:approvalId',
    wrap(async (req) => {
      const decision = parse(z.enum(['approve', 'reject']), req.body?.decision);
      const a = store.approval(String(req.params.approvalId));
      if (!a) throw new HttpError(404, 'NOT_FOUND');
      if (a.status !== 'pending') throw new HttpError(409, 'ALREADY_DECIDED');
      store.decideApproval(a.id, decision === 'approve' ? 'approved' : 'rejected');
      if (decision === 'approve') {
        const agent = parse(z.enum(INSURERS), a.agent);
        const m = store.messages('requests', a.tradeId)[0];
        if (m) {
          void d.insurers[agent].onRequest(m.body as RequestMsg, { consensusAt: new Date(), seq: m.seq }, { approved: true });
        }
      }
      return store.approval(a.id);
    }),
  );

  app.get(
    '/recovery/:id',
    wrap((req) => {
      const c = d.recovery.get(id(req));
      if (!c) throw new HttpError(404, 'NOT_FOUND');
      return withoutLetter(c);
    }),
  );
  // The dispute letter, for the seller's wallet only: sign letterMessage(tradeId, signedAt) (src/letter.ts) with it.
  app.post(
    '/recovery/:id/letter',
    wrap((req) => {
      const tradeId = id(req);
      const c = d.recovery.get(tradeId);
      if (!c) throw new HttpError(404, 'NOT_FOUND');
      const a = parse(LetterAccess, req.body);
      const why = letterAccessError({ tradeId, sellerWallet: d.seller.wallet, ...a });
      if (why) throw new HttpError(403, 'FORBIDDEN', why);
      if (!c.letter) throw new HttpError(409, 'NO_LETTER', `case is ${c.phase}`);
      return { tradeId, letter: c.letter, model: c.letterModel, replyDeadline: c.replyDeadline };
    }),
  );
  // The buyer's review on BuyerLock: the team opens one (no claim) or approves a forfeit, with a reason kept here.
  app.get(
    '/reviews/:id',
    wrap((req) => d.recovery.review(id(req))),
  );
  app.post(
    '/reviews/:id/open',
    wrap((req) => {
      const b = parse(Decision, req.body);
      return step(d.recovery.openReview(id(req), b.approvedBy, b.reason));
    }),
  );
  app.post(
    '/reviews/:id/forfeit',
    wrap((req) => {
      const b = parse(Decision, req.body);
      return step(d.recovery.proposeForfeit(id(req), b.approvedBy, b.reason));
    }),
  );
  // The seller re-checks the hold (one Reclaim verification); a lifted hold asks the seller's agent to repay.
  app.post(
    '/recovery/:id/recheck',
    wrap((req) => step(d.recovery.recheck(id(req)))),
  );
  // Asks the seller's agent to repay again, after a lifted hold whose repayment failed.
  app.post(
    '/recovery/:id/repay',
    wrap((req) => step(d.recovery.askRepay(id(req)))),
  );
  app.post(
    '/recovery/:id/write-off',
    wrap((req) => d.recovery.writeOff(id(req), parse(z.string().trim().min(1).max(80), req.body?.approvedBy))),
  );

  app.use((_req: Request, res: Response) => void res.status(404).json({ error: { code: 'NOT_FOUND' } }));
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return void res.status(err.status).json({ error: { code: err.code, message: err.message } });
    if (err instanceof EvidenceError) return void res.status(502).json({ error: { code: `EVIDENCE_${err.code}`, message: err.message } });
    if ((err as { type?: string }).type === 'entity.parse.failed') return void res.status(400).json({ error: { code: 'BAD_JSON' } });
    res.status(500).json({ error: { code: 'INTERNAL', message: err.message } });
  });
  return app;
}
