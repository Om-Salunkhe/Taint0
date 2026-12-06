// Step 4: the records that make each name an agent identity (all on Sepolia ENSv2):
//   team writes (it keeps root roles on every resolver):
//     addr for Hedera (ENSIP-11 coin type 0x80000000|296) and the default EVM coin type
//     agent-registration[<ERC-7930 ERC-8004 registry on 296>][<agentId>] = "1"            ENSIP-25
//     accounts-chains, accounts[296], accounts[296][<addr>] = (expiresAt, agent's EIP-712 consent)   ENSIP-28
//     agent-endpoint[web|a2a|x402] when the public URLs are set                            ENSIP-26
//     taintzero.eth: agent-context for the fleet + taintzero.insurers (the live insurer list)
//   each agent writes with its own key (Enhanced Access Control grants from fleet.ts):
//     agent-context (ENSIP-26), payment-preference (ENSIP-31), taintzero.status
//
// Run: bun run ens:records   (re-run any time; it rewrites from config and the deployment records)

import { ethers } from 'ethers';
import { ABI, AGENTS, ERC8004_IDENTITY, ROOT_NAME, SEPOLIA_CHAIN_ID, agentWallet, dns, fmtEth, loadRecord, provider, step, teamSigner } from './lib.js';
import { HEDERA_CHAIN_ID, PUBLIC, agentContext } from './profile.js';
import { buildConsent, consentTypes, erc7930, CONSENT_TYPEHASH } from '../../src/ens-standards.js';

const HEDERA_USDC = '0x0000000000000000000000000000000000068cDa';
const AGENT_GAS = ethers.parseEther('0.001');
const CONSENT_DAYS = 180;

const team = teamSigner();
const rec = loadRecord(team.address);
const iface = new ethers.Interface(ABI.resolver);
const coder = ethers.AbiCoder.defaultAbiCoder();
const coinHedera = 0x80000000n | BigInt(HEDERA_CHAIN_ID);
const coinDefaultEvm = 0x80000000n;

if (ethers.id('Consent(bytes32 node,uint256 accountChainId,address account,uint256 expiresAt)') !== CONSENT_TYPEHASH) {
  throw new Error('ENSIP-28 Consent typehash mismatch');
}
console.log(`team ${team.address}  balance ${fmtEth(await provider.getBalance(team.address))} SepoliaETH`);

const insurers: string[] = [];
for (const a of AGENTS) {
  const r = rec.agents[a.label];
  if (!r?.erc8004AgentId) throw new Error(`${a.label}: run ens:fleet and ens:erc8004 first`);
  const name = r.name;
  const node = ethers.namehash(name);
  const dn = dns(name);
  const agent = agentWallet(a.keyVar);
  if (a.role === 'insurer') insurers.push(a.label);

  // ENSIP-28 consent, signed by the agent's own key.
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + CONSENT_DAYS * 86400);
  const consent = buildConsent(node, HEDERA_CHAIN_ID, agent.address, expiresAt);
  const sig = await agent.signTypedData(consent.domain(SEPOLIA_CHAIN_ID), consentTypes, consent.message);
  const accountKey = `accounts[${HEDERA_CHAIN_ID}][${agent.address.toLowerCase()}]`;

  const regKey = `agent-registration[${erc7930(HEDERA_CHAIN_ID, ERC8004_IDENTITY)}][${r.erc8004AgentId}]`;
  const calls = [
    iface.encodeFunctionData('setAddress', [dn, coinHedera, agent.address]),
    iface.encodeFunctionData('setAddress', [dn, coinDefaultEvm, agent.address]),
    iface.encodeFunctionData('setText', [dn, regKey, '1']),
    // Lets a client go ENS -> registry (ENSIP-25 itself only defines registry -> ENS): which agent to check.
    iface.encodeFunctionData('setText', [dn, 'taintzero.erc8004', `eip155:${HEDERA_CHAIN_ID}:${ERC8004_IDENTITY}:${r.erc8004AgentId}`]),
    iface.encodeFunctionData('setData', [dn, 'accounts-chains', coder.encode(['uint256'], [HEDERA_CHAIN_ID])]),
    iface.encodeFunctionData('setData', [dn, `accounts[${HEDERA_CHAIN_ID}]`, coder.encode(['address'], [agent.address])]),
    iface.encodeFunctionData('setData', [dn, accountKey, coder.encode(['uint256', 'bytes'], [expiresAt, sig])]),
  ];
  if (PUBLIC.web) calls.push(iface.encodeFunctionData('setText', [dn, 'agent-endpoint[web]', a.role === 'insurer' ? `${PUBLIC.web}/agents/info?agent=${a.label}` : PUBLIC.web]));
  if (PUBLIC.agentsApi) calls.push(iface.encodeFunctionData('setText', [dn, 'agent-endpoint[a2a]', `${PUBLIC.agentsApi}/agents`]));
  if (PUBLIC.fraud && a.label === 'vanguard') calls.push(iface.encodeFunctionData('setText', [dn, 'agent-endpoint[x402]', PUBLIC.fraud]));

  const teamRes = new ethers.Contract(r.resolver, ABI.resolver, team);
  await step(`${name}: address, ERC-8004 link, owned account (team)`, async () => (await teamRes.multicall(calls)).wait());

  // The agent's own records, written with its own key where it has a delegated resolver.
  const context = agentContext(a.label);
  const payPref = erc7930(HEDERA_CHAIN_ID, HEDERA_USDC);
  const status = JSON.stringify({ state: 'open', updatedAt: new Date().toISOString() });
  const own = [
    iface.encodeFunctionData('setText', [dn, 'agent-context', context]),
    iface.encodeFunctionData('setData', [dn, 'payment-preference', payPref]),
    iface.encodeFunctionData('setText', [dn, 'taintzero.status', status]),
  ];
  if (a.ownResolver) {
    if ((await provider.getBalance(agent.address)) < AGENT_GAS / 2n) {
      await step(`send ${fmtEth(AGENT_GAS)} SepoliaETH gas to ${a.label}`, async () => (await team.sendTransaction({ to: agent.address, value: AGENT_GAS })).wait());
    }
    const agentRes = new ethers.Contract(r.resolver, ABI.resolver, agent);
    for (const call of own) {
      const fn = iface.parseTransaction({ data: call })!;
      await step(`${name}: ${fn.args[1]} (agent's own key)`, async () => (await agentRes.getFunction(fn.name)(...fn.args)).wait());
    }
  } else {
    await step(`${name}: context, payment preference, status (team)`, async () => (await teamRes.multicall(own)).wait());
  }
}

// The root: what the fleet is, and which insurers are live. fleet.ts prune/spawn keeps the list current.
const rootRes = new ethers.Contract(rec.root.resolver!, ABI.resolver, team);
const rootDn = dns(ROOT_NAME);
const rootContext = [
  `# Taint Zero (${ROOT_NAME})`,
  '',
  'Insured P2P USDC-for-rupee trades on Hedera. Every agent is a name under this one:',
  ...AGENTS.map((a) => `- ${a.label}.${ROOT_NAME}: ${a.role}`),
  '',
  `Insurers in the market: text record \`taintzero.insurers\`. Each agent's terms: its \`agent-context\`.`,
].join('\n');
await step(`${ROOT_NAME}: fleet context and insurer list`, async () =>
  (await rootRes.multicall([
    iface.encodeFunctionData('setText', [rootDn, 'agent-context', rootContext]),
    iface.encodeFunctionData('setText', [rootDn, 'taintzero.insurers', insurers.join(',')]),
    ...(PUBLIC.web ? [iface.encodeFunctionData('setText', [rootDn, 'url', PUBLIC.web])] : []),
  ])).wait(),
);
console.log(`balance left ${fmtEth(await provider.getBalance(team.address))} SepoliaETH`);
