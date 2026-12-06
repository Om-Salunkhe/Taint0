// Runs all six agents in one process: the topic bus, the three insurers (Vanguard's paid fraud-check endpoint too),
// the buyer, seller and recovery agents, and the HTTP API.

import { resolve } from 'node:path';
import OpenAI from 'openai';
import { apiServer } from './api.js';
import { Bus } from './bus.js';
import { Buyer } from './buyer.js';
import { Chain } from './chain.js';
import { Matcher } from './matching.js';
import { INSURERS, loadConfig, ROLES, type InsurerKey, type Role } from './config.js';
import { EnsDirectory } from './ens.js';
import { EvidenceClient } from './evidence.js';
import { FraudCheckBuyer, fraudServer, MatchingFeePayer } from './fraud.js';
import { agentClient, Mirror } from './hedera.js';
import { Insurer } from './insurer.js';
import { Pools } from './pools.js';
import { Recovery } from './recovery.js';
import { Seller } from './seller.js';
import { Store } from './store.js';

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

const cfg = loadConfig();
const store = new Store(resolve(cfg.dataFile));
const mirror = new Mirror(cfg.mirrorUrl);
const evidence = new EvidenceClient(cfg.evidenceUrl, cfg.attesterAddress);
// Reads OPENAI_API_KEY.
const llm = new OpenAI();
const chain = new Chain(cfg);
const pools = new Pools(cfg, mirror, store, chain);
const clients = Object.fromEntries(ROLES.map((r) => [r, agentClient(cfg.network, cfg.accounts[r].id, cfg.accounts[r].key)])) as Record<
  Role,
  ReturnType<typeof agentClient>
>;

// ENS identities on Sepolia ENSv2: every agent is a name under ENS_ROOT (scripts/ens set them up).
const ens = cfg.ens ? new EnsDirectory({ root: cfg.ens.root, rpcUrl: cfg.ens.rpcUrl, hederaRpcUrl: cfg.jsonRpcUrl }) : undefined;

const fraudBuyer = cfg.insurers.alpha.fraudCheck === 'buy' ? new FraudCheckBuyer(cfg, store) : undefined;
const insurers = Object.fromEntries(
  INSURERS.map((k) => [
    k,
    new Insurer({ cfg, key: k, store, evidence, pools, hedera: clients[k], llm, chain, mirror, ...(k === 'alpha' && fraudBuyer ? { fraudBuyer } : {}), ...(ens && { ens }), log }),
  ]),
) as Record<InsurerKey, Insurer>;
const buyer = new Buyer({ cfg, store, evidence, chain, mirror, hedera: clients.buyer, log });
const seller = new Seller({ cfg, store, evidence, mirror, chain, hedera: clients.seller, ...(ens && { ens }), log });
// A lifted hold: the recovery agent asks the seller's agent to repay the pools.
const recovery = new Recovery({ cfg, store, evidence, chain, hedera: clients.recovery, llm, log, onHoldLifted: (id) => seller.repay(id) });
const matcher = new Matcher({ cfg, store, evidence, pools, chain, buyer, seller, log });

const bus = new Bus(cfg, mirror, store, log);
bus.on('requests', (req, meta) => {
  seller.onRequest(req, meta);
  for (const k of INSURERS) void insurers[k].onRequest(req, meta);
});
bus.on('decisions', (dec, meta) => {
  for (const k of INSURERS) insurers[k].onDecision(dec, meta);
});
bus.on('evidence', async (e) => {
  recovery.onEvidence(e);
  await Promise.all(INSURERS.map((k) => insurers[k].onEvidence(e)));
});

// Startup report: accounts and balances, contracts, model.
for (const r of ROLES) {
  try {
    const usdc = await mirror.tokenBalance(cfg.accounts[r].id, cfg.usdcTokenId);
    log(`[startup] ${r.padEnd(8)} ${cfg.accounts[r].id}  USDC ${(Number(usdc) / 1e6).toFixed(2)}`);
  } catch (err) {
    log(`[startup] ${r} ${cfg.accounts[r].id}: ${(err as Error).message}`);
  }
}
log(`[startup] insurer model ${cfg.insurerModel}, recovery model ${cfg.recoveryModel}`);
log(`[startup] contracts ${chain.ready ? 'set' : 'not set: contract steps will report "waiting for contracts"'}`);
if (ens) {
  try {
    const live = await ens.insurers();
    log(`[startup] ENS ${cfg.ens!.root} on Sepolia: insurers ${live.join(', ') || 'none'}; quotes are checked against their ENS identities`);
  } catch (err) {
    log(`[startup] ENS ${cfg.ens!.root} not reachable yet: ${(err as Error).message}`);
  }
} else {
  log('[startup] ENS off (ENS_ROOT not set): quotes are checked against the signature only');
}
try {
  const info = await evidence.attester();
  log(`[startup] evidence service ${cfg.evidenceUrl} signs as ${info.signer}`);
} catch (err) {
  log(`[startup] evidence service not reachable yet: ${(err as Error).message}`);
}

if (cfg.insurers.vanguard.fraudCheck === 'sell') {
  fraudServer({ cfg, store, evidence, log, matcher }).listen(cfg.fraudPort, () => log(`[vanguard] fraud check on :${cfg.fraudPort} (x402)`));
}
const feePayer = cfg.matchingFeeAccount ? new MatchingFeePayer(cfg, store) : undefined;
apiServer({ cfg, store, buyer, seller, insurers, recovery, pools, matcher, feePayer, ...(ens && { ens }) }).listen(cfg.apiPort, cfg.apiHost, () =>
  log(`[api] http://${cfg.apiHost}:${cfg.apiPort}`),
);

seller.resume();
buyer.resume();
bus.start();
setInterval(() => {
  for (const k of INSURERS) void insurers[k].sweep().catch((err) => log(`[${k}] sweep failed: ${(err as Error).message}`));
  recovery.sweep();
  void buyer.sweepLocks();
  void recovery.sweepReviews();
  void matcher.sweep().catch((err) => log(`[matcher] sweep failed: ${(err as Error).message}`));
}, 60_000);

const stop = async () => {
  log('[shutdown] stopping');
  await bus.stop();
  for (const c of Object.values(clients)) c.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
