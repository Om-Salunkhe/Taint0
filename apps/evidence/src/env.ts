// Settings from the environment (.env in development). Secrets are read here and nowhere else.
import { fileURLToPath } from 'node:url';

const num = (v: string | undefined, fallback: number) => (v && Number.isFinite(Number(v)) ? Number(v) : fallback);

export const env = {
  reclaimOrgSecret: process.env.RECLAIM_ORG_SECRET || undefined,
  reclaimOrgEthPrivateKey: process.env.RECLAIM_ORG_ETH_PRIVATE_KEY || undefined,
  attesterPrivateKey: process.env.ATTESTER_PRIVATE_KEY || undefined,
  attesterIdSalt: process.env.ATTESTER_ID_SALT || 'taintzero-dev-salt-change-me',
  chainId: num(process.env.ATTESTER_CHAIN_ID, 296),
  verifyingContract: process.env.ATTESTER_VERIFYING_CONTRACT || undefined,
  port: num(process.env.PORT, 4000),
  corsOrigins: (process.env.CORS_ORIGINS ?? '*').split(',').map((s) => s.trim()).filter(Boolean),
  /** Public base URL of the Demo Bank test bank (apps/demo-bank), for `hold_demo`. Unset: that check is off. */
  demoBankUrl: process.env.DEMO_BANK_URL?.trim().replace(/\/+$/, '') || undefined,
  /** Where proof sessions and trade results are kept. No raw bank values are stored. */
  dataFile: process.env.EVIDENCE_DATA_FILE || fileURLToPath(new URL('../.data/evidence.json', import.meta.url)),
};
