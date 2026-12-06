// Reclaim delivers results here. Every result is verified with `reclaim.results.receive` before anything is
// stored. Respond 503 only when a retry can help (ResultVerificationError.retryable); 2xx for everything else,
// including results that failed verification, so Reclaim doesn't retry what a retry can't fix.

import { ResultVerificationError, type CallbackBody, type DeliveryEnvelope } from '@reclaimprotocol/client';
import type { FastifyPluginAsync } from 'fastify';
import { evaluate, type VerifiedProof } from './attester.js';
import { env } from './env.js';
import { reclaim } from './reclaim.js';
import * as store from './store.js';
import * as trades from './trades.js';
import type { ProofStatus } from './types.js';

/** A verified result that isn't bound to the expected session. Retrying can't fix it. */
class SessionBindingError extends Error {
  readonly reason = 'session-not-bound';
}

/**
 * Verifies a delivery and binds it to `sessionId`.
 *
 * Workaround (client 0.2.9): AI-session proofs put the AI agent's own session ID in `context.reclaimSessionId`
 * and the Builder session ID in `context.builderSessionId`, so the proof-level check fails with
 * `session-mismatch`. On exactly that failure, verify again without the proof-level session check and enforce
 * the same binding here: the signed envelope's `reclaimSessionId` and every proof's `builderSessionId`.
 */
async function receiveBound(body: CallbackBody, sessionId: string) {
  const orgEthPrivateKey = env.reclaimOrgEthPrivateKey;
  try {
    return await reclaim().results.receive(body, { reclaimSessionId: sessionId, orgEthPrivateKey });
  } catch (err) {
    const sessionMismatch =
      err instanceof ResultVerificationError && (err.outcome.proofs ?? []).some((p) => p.reason === 'session-mismatch');
    if (!sessionMismatch) throw err;
  }
  const delivery = await reclaim().results.receive(body, { orgEthPrivateKey });
  if (delivery.kind !== 'result') return delivery;
  const envelopeSession = (delivery.result.payload as { reclaimSessionId?: string }).reclaimSessionId;
  const proofsBound = (delivery.result.proofs ?? []).every((p) => p.data?.context?.builderSessionId === sessionId);
  if (envelopeSession !== sessionId || !proofsBound) throw new SessionBindingError();
  return delivery;
}

/** Rules, attestation and match data for a verified result; the raw values stop here. */
function record(p: NonNullable<ReturnType<typeof store.getProof>>, input: NonNullable<ReturnType<typeof store.getInput>>, proofs: { proofValid?: boolean; data?: { extractedParameters?: Record<string, string>; context?: Record<string, unknown> }; proof?: { identifier?: string; claimData: { timestampS: number; identifier?: string } } }[]) {
  const verified: VerifiedProof[] = proofs
    .filter((x) => x.proofValid && x.data)
    .map((x) => ({
      extractedParameters: x.data!.extractedParameters ?? {},
      context: x.data!.context ?? {},
      timestampS: x.proof?.claimData.timestampS ?? NaN,
      identifier: x.proof?.identifier ?? x.proof?.claimData.identifier,
    }));
  const result = evaluate(p.check, input, verified, new Date(p.createdAt));
  store.dropInput(p.id);
  trades.recordResult(p.tradeId, p.check, p.id, result);
  store.updateProof(p, {
    status: 'success',
    rules: result.rules,
    pass: result.pass,
    attestation: result.attestation,
    ...(result.riskFeatures && { riskFeatures: result.riskFeatures }),
    ...(result.hold && { hold: result.hold }),
    ...(result.walletPass && { walletPass: result.walletPass }),
    ...(result.reclaim && { reclaim: result.reclaim }),
  });
  return result;
}

export const callback: FastifyPluginAsync = async (app) => {
  /**
   * Local only: evaluates a finished seller UPI proof again from the result Reclaim still stores (kept 7 days for a
   * callback that wasn't delivered), after a parser fix. Same signature checks as the callback. The input is rebuilt
   * from the trade: its amount, and the UTR only if `utr` is sent. Refused through the tunnel and for passed proofs.
   */
  app.post<{ Params: { id: string }; Body: { utr?: string } | undefined }>('/v1/proofs/:id/reevaluate', async (req, reply) => {
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip) && !req.headers['cf-connecting-ip'] && !req.headers['x-forwarded-for'];
    if (!local) return reply.code(403).send({ error: 'local only' });
    const p = store.getProof(req.params.id);
    const t = p && store.getTrade(p.tradeId);
    if (!p || !t) return reply.code(404).send({ error: 'unknown proof' });
    const failed = !p.pass || t.payment?.pass === false;
    if (!failed || p.status !== 'success' || !['upi_received_sbi', 'upi_received_icici', 'upi_received_kotak'].includes(p.check)) {
      return reply.code(409).send({ error: 'only a finished seller UPI proof whose rules or payment match failed' });
    }
    const r = (await reclaim().api('GetVerificationResult', { params: { sessionId: p.id } })) as { data?: { items?: { event: string; payload: string | null }[] } };
    const item = (r.data?.items ?? []).find((i) => i.event === 'verification_success' && i.payload);
    if (!item) return reply.code(410).send({ error: 'Reclaim no longer holds the result' });
    const delivery = await receiveBound({ sessionId: p.id, data: item.payload } as unknown as CallbackBody, p.id);
    if (delivery.kind !== 'result') return reply.code(422).send({ error: 'not a result' });
    const utr = req.body?.utr;
    const result = record(p, { tradeId: p.tradeId, amountInr: t.amountInr, ...(utr ? { utr } : {}) }, delivery.result.proofs ?? []);
    req.log.info({ proofId: p.id, tradeId: p.tradeId, check: p.check, pass: result.pass }, 'Attestation signed again');
    return { pass: result.pass, rules: result.rules, payment: store.getTrade(p.tradeId)?.payment && { pass: store.getTrade(p.tradeId)!.payment!.pass, rules: store.getTrade(p.tradeId)!.payment!.rules } };
  });

  app.post<{ Body: DeliveryEnvelope }>('/reclaim/callback', async (req, reply) => {
    // The expected session comes from the store, so a forged envelope can't pick its own session.
    const p = req.body?.sessionId && store.getProof(req.body.sessionId);
    if (!p) {
      req.log.warn({ sessionId: req.body?.sessionId }, 'Callback for an unknown session');
      return reply.send();
    }

    try {
      const delivery = await receiveBound(req.body as CallbackBody, p.id);
      if (delivery.kind !== 'result') return reply.send();

      const { payload, proofs = [] } = delivery.result;
      const { status } = payload.verification_session as { status: ProofStatus };
      if (status !== 'success') {
        store.updateProof(p, { status, error: { code: status } });
        return reply.send();
      }

      const input = store.getInput(p.id);
      if (!input) return reply.send(); // Already evaluated (a duplicate delivery).

      // Only cryptographically verified values reach the attester.
      const verified: VerifiedProof[] = proofs
        .filter((x) => x.proofValid && x.data)
        .map((x) => ({
          extractedParameters: x.data!.extractedParameters ?? {},
          context: x.data!.context ?? {},
          timestampS: x.proof?.claimData.timestampS ?? NaN,
          identifier: x.proof?.identifier ?? x.proof?.claimData.identifier,
        }));
      const result = evaluate(p.check, input, verified, new Date(p.createdAt));

      // Raw values go no further than this function: keep the rules, the signed attestation and match hashes.
      store.dropInput(p.id);
      trades.recordResult(p.tradeId, p.check, p.id, result);
      store.updateProof(p, {
        status,
        rules: result.rules,
        pass: result.pass,
        attestation: result.attestation,
        ...(result.riskFeatures && { riskFeatures: result.riskFeatures }),
        ...(result.hold && { hold: result.hold }),
        ...(result.walletPass && { walletPass: result.walletPass }),
        ...(result.reclaim && { reclaim: result.reclaim }),
      });
      req.log.info({ proofId: p.id, tradeId: p.tradeId, check: p.check, pass: result.pass }, 'Attestation signed');
      return reply.send();
    } catch (err) {
      if (err instanceof SessionBindingError) {
        req.log.error({ proofId: p.id }, 'Result not bound to this session');
        store.updateProof(p, { status: 'error', error: { code: err.reason } });
        return reply.send();
      }
      if (!(err instanceof ResultVerificationError)) throw err;
      const proofReasons = err.outcome.proofs?.map((x) => x.reason) ?? [];
      req.log.error({ reason: err.reason, proofs: proofReasons }, 'Result failed verification');
      if (err.retryable) return reply.code(503).send();
      store.updateProof(p, { status: 'error', error: { code: [err.reason, ...proofReasons].filter(Boolean).join(': ') } });
      return reply.send();
    }
  });
};
