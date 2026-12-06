// Resolves every Taint Zero agent name through the ENSv2 Universal Resolver and prints what a client verifies:
// owned accounts (ENSIP-28), the ERC-8004 link (ENSIP-25), endpoints, payment preference and status.
// Reads only; uses the same code as the seller's agent (src/ens.ts).
//
// Run: bun run ens:check

import { EnsDirectory } from '../../src/ens.js';
import { RPC_URL, ROOT_NAME } from './lib.js';

const ens = new EnsDirectory({ root: ROOT_NAME, rpcUrl: RPC_URL, hederaRpcUrl: process.env.JSON_RPC_URL?.trim() || 'https://testnet.hashio.io/api' });
const tick = (ok: boolean | undefined) => (ok ? '✓' : '✗');

const insurers = await ens.insurers();
console.log(`${ROOT_NAME}: insurers in the market → ${insurers.join(', ') || 'none'}\n`);

for (const label of ['sentinel', 'vanguard', 'alpha', 'recovery', 'seller', 'buyer']) {
  const id = await ens.identity(`${label}.${ROOT_NAME}`, true);
  console.log(`${id.name}  ${tick(id.resolves)} resolves  hedera ${id.hederaAddress ?? '-'}`);
  for (const a of id.ownedAccounts) console.log(`  ${tick(a.verified)} owned account eip155:${a.chainId}:${a.address}${a.reason ? ` (${a.reason})` : ''}`);
  if (id.erc8004) console.log(`  ${tick(id.erc8004.linked)} ERC-8004 ${id.erc8004.registry} #${id.erc8004.agentId}${id.erc8004.reason ? ` (${id.erc8004.reason})` : ''}`);
  console.log(`  pay in ${id.paymentPreference.join(', ') || '-'}   status ${id.status?.state ?? '-'}   context ${id.context ? `${id.context.length} chars` : '-'}`);
  if (Object.keys(id.endpoints).length) console.log(`  endpoints ${JSON.stringify(id.endpoints)}`);
  if (insurers.includes(id.name) && id.hederaAddress) {
    const why = await ens.verifySigner(id.name, id.hederaAddress);
    console.log(`  ${tick(!why)} may sign quotes${why ? `: ${why}` : ''}`);
  }
}
