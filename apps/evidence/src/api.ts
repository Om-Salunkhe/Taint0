// The public HTTP API (v1). Any UI calls these; see README.md for the flow and examples.

import type { FastifyPluginAsync } from 'fastify';
import { attesterInfo } from './attester.js';
import { CHECKS, checkInfo, type CheckId } from './checks.js';
import { reclaim } from './reclaim.js';
import * as store from './store.js';
import * as trades from './trades.js';
import type { StartProofRequest } from './types.js';

const startBody = {
  type: 'object',
  required: ['check', 'amountInr'],
  additionalProperties: false,
  properties: {
    check: { type: 'string', enum: Object.keys(CHECKS) },
    amountInr: { type: 'number', exclusiveMinimum: 0, maximum: 100_000_000 },
    utr: { type: 'string', pattern: '^[A-Za-z0-9]{6,32}$' },
    buyerName: { type: 'string', maxLength: 120 },
    buyerWallet: { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' },
    sellerWallet: { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' },
  },
} as const;

const tradeParams = {
  type: 'object',
  required: ['tradeId'],
  properties: { tradeId: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$' } },
} as const;

// The 30-second cap keeps a held request under typical proxy and browser timeouts.
const waitQuery = { type: 'object', properties: { wait: { type: 'integer', minimum: 0, maximum: 30 } } } as const;

const fail = (code: string, message?: string) => ({ error: { code, ...(message ? { message } : {}) } });

export const api: FastifyPluginAsync = async (app) => {
  app.get('/checks', async () => Object.values(CHECKS).map(checkInfo));

  app.get('/attester', async () => attesterInfo());

  // Starts a proof: creates a Reclaim AI session tied to the trade. Open `verificationUrl` for the user.
  app.post<{ Params: { tradeId: string }; Body: StartProofRequest }>(
    '/trades/:tradeId/proofs',
    { schema: { params: tradeParams, body: startBody } },
    async (req, reply) => {
      const { tradeId } = req.params;
      const { check, amountInr, utr, buyerName, buyerWallet, sellerWallet } = req.body;
      const def = CHECKS[check as CheckId];
      // A check with no start page (and no email route) isn't configured here, e.g. hold_demo without DEMO_BANK_URL.
      if (!def.email && def.loginUrls.length === 0) {
        return reply.code(503).send(fail('CHECK_NOT_CONFIGURED', `${def.id} has no start page configured.`));
      }
      if (def.needsUtr && !utr) return reply.code(400).send(fail('UTR_REQUIRED', `${def.id} needs the payment's UTR.`));
      const existing = store.getTrade(tradeId);
      if (existing && existing.amountInr !== amountInr) {
        return reply.code(409).send(fail('TRADE_AMOUNT_MISMATCH', `Trade ${tradeId} is for ₹${existing.amountInr}.`));
      }
      const input = { tradeId, amountInr, utr, buyerName: buyerName ?? existing?.buyerName, buyerWallet, sellerWallet };

      try {
        const { data: session } = await reclaim().api('CreateAiVerificationSession', {
          body: {
            prompt: def.prompt(input),
            dataPoints: def.dataPoints,
            ...(def.loginUrls.length ? { loginUrls: def.loginUrls } : {}),
            geoLocation: 'IN',
            isEmailVerificationAllowed: !!def.email,
            // The trade ID rides in the proof's context, so a proof can't be reused for another trade.
            context: { tzTradeId: tradeId, tzCheck: check },
          },
        });
        // The trade exists from its first started proof; its amount is fixed from then on.
        store.upsertTrade(tradeId, amountInr, input.buyerName);
        return reply.code(201).send(store.createProof(def.id, input, session));
      } catch (err) {
        req.log.error({ err }, 'Reclaim rejected the session');
        return reply.code(502).send(fail('SESSION_CREATE_FAILED'));
      }
    },
  );

  // With ?wait=N (seconds), holds the request until the proof changes or N seconds pass.
  app.get<{ Params: { id: string }; Querystring: { wait?: number } }>(
    '/proofs/:id',
    { schema: { querystring: waitQuery } },
    async (req, reply) => {
      const p = store.getProof(req.params.id);
      if (!p) return reply.code(404).send(fail('NOT_FOUND'));
      const wait = req.query.wait ?? 0;
      if (p.status === 'pending' && wait > 0) await store.waitForChange(p.id, wait * 1000);
      if (p.status === 'pending') {
        // Cancelled and expired sessions may never reach the callback, so ask Reclaim.
        const { status } = await reclaim().sessions.get(p.id);
        // Success comes only from the verified callback, never from this read.
        if (status !== 'pending' && status !== 'success') store.updateProof(p, { status, error: { code: status } });
      }
      return p;
    },
  );

  app.get<{ Params: { tradeId: string } }>('/trades/:tradeId', { schema: { params: tradeParams } }, async (req, reply) => {
    const t = store.getTrade(req.params.tradeId);
    if (!t) return reply.code(404).send(fail('NOT_FOUND'));
    return trades.view(t);
  });
};
