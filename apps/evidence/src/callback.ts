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

export const callback: FastifyPluginAsync = async (app) => {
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
