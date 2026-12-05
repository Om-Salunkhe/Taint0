import { ReclaimVerification } from '@reclaimprotocol/client';
import { env } from './env.js';

let client: ReturnType<typeof ReclaimVerification.create> | undefined;

/** The Reclaim client, created on first use so the server (and tests) can start without the org key. */
export function reclaim() {
  if (!env.reclaimOrgSecret) throw new Error('RECLAIM_ORG_SECRET is not set. Add it to apps/evidence/.env.');
  client ??= ReclaimVerification.create({ orgSecret: env.reclaimOrgSecret });
  return client;
}
