// Step 3: register each agent in the ERC-8004 Identity Registry on Hedera testnet, with the agent's own key, and
// publish its registration file (a data: URI, so nothing to host). The file names the agent's ENS name; the ENS
// side links back with an ENSIP-25 agent-registration record (records.ts).
//
// Run: bun run ens:erc8004   (safe to re-run: updates the file when it changed)

import { ethers } from 'ethers';
import { AGENTS, ERC8004_IDENTITY, agentWallet, loadRecord, saveRecord, step, teamSigner } from './lib.js';
import { HEDERA_CHAIN_ID, dataUri, registrationFile } from './profile.js';

const hedera = new ethers.JsonRpcProvider(process.env.JSON_RPC_URL?.trim() || 'https://testnet.hashio.io/api', HEDERA_CHAIN_ID, { staticNetwork: true });
const ABI = [
  'function register() returns (uint256 agentId)',
  'function setAgentURI(uint256 agentId, string newURI)',
  'function tokenURI(uint256 agentId) view returns (string)',
  'function ownerOf(uint256 agentId) view returns (address)',
  'event Registered(uint256 indexed agentId, string agentURI, address indexed owner)',
];

const rec = loadRecord(teamSigner().address);
rec.erc8004 = { chainId: HEDERA_CHAIN_ID, registry: ERC8004_IDENTITY };

for (const a of AGENTS) {
  const r = rec.agents[a.label];
  if (!r) throw new Error(`${a.label} has no ENS name yet: run ens:fleet first`);
  const wallet = agentWallet(a.keyVar, hedera);
  const reg = new ethers.Contract(ERC8004_IDENTITY, ABI, wallet);

  if (!r.erc8004AgentId) {
    const id = await step(`register ${r.name} in ERC-8004 (Hedera testnet)`, async () => {
      const tx = await reg.getFunction('register()')();
      const rc = await tx.wait();
      for (const log of rc.logs) {
        try {
          const ev = reg.interface.parseLog(log);
          if (ev?.name === 'Registered') return ev.args.agentId as bigint;
        } catch {
          // Transfer etc.
        }
      }
      throw new Error(`no Registered event in ${tx.hash}`);
    });
    r.erc8004AgentId = id.toString();
    saveRecord(rec);
  }

  const id = BigInt(r.erc8004AgentId);
  const owner = (await reg.ownerOf(id)) as string;
  if (owner.toLowerCase() !== wallet.address.toLowerCase()) throw new Error(`ERC-8004 agent ${id} is owned by ${owner}, not ${a.label}`);
  const uri = dataUri(registrationFile(a.label, id));
  if ((await reg.tokenURI(id)) !== uri) {
    await step(`publish ${a.label}'s registration file (agent ${id})`, async () => (await reg.setAgentURI(id, uri)).wait());
  }
  console.log(`${r.name.padEnd(26)} ERC-8004 agent ${id}  owner ${owner}`);
}
saveRecord(rec);
