// Step 2: the agent fleet as a subtree of taintzero.eth (ENSv2).
//   - a UserRegistry for taintzero.eth (setSubregistry on the .eth registry), so every agent is a subname token;
//   - one PermissionedResolver per insurer / recovery agent, owned by the team, so Enhanced Access Control can hand
//     each agent the right to edit only its own records (EAC grants are per resolver, not per name);
//   - the subnames, each owned by the agent's own key; the team keeps root roles and can prune any of them.
//
// Run: bun run ens:fleet                 set up (safe to re-run)
//      bun run ens:fleet prune <label>   remove an agent from the fleet (unregister its subname)
//      bun run ens:fleet spawn <label>   (re)create an agent's subname on its resolver

import { ethers } from 'ethers';
import {
  ABI, AGENTS, ALL_ROLES, ENS, REG, ROOT_LABEL, ROOT_NAME, deployProxy, deployResolver, fmtEth, labelhash,
  agentWallet, loadRecord, provider, saveRecord, step, teamSigner, type AgentLabel,
} from './lib.js';

/** Text and data keys each agent may write itself (everything else stays with the team). */
export const DELEGATED_TEXT = ['agent-context', 'taintzero.status'];
export const DELEGATED_DATA = ['payment-preference'];

const team = teamSigner();
const rec = loadRecord(team.address);
const ethRegistry = new ethers.Contract(ENS.ethRegistry, ABI.registry, team);
const resolverIface = new ethers.Interface(ABI.resolver);
const [cmd, arg] = process.argv.slice(2);

console.log(`team ${team.address}  balance ${fmtEth(await provider.getBalance(team.address))} SepoliaETH`);
if (!rec.root.tokenId) throw new Error(`${ROOT_NAME} is not registered yet: run ens:register first`);
const expiry = BigInt((rec.root.expiresAt ?? Math.floor(Date.now() / 1000) + 365 * 86400) - 86400);

// ---- the subregistry ----
async function ensureSubregistry() {
  const current = (await ethRegistry.getSubregistry(ROOT_LABEL)) as string;
  if (current !== ethers.ZeroAddress) {
    rec.root.subregistry = current;
    return new ethers.Contract(current, ABI.registry, team);
  }
  let addr = rec.root.subregistry;
  if (!addr) {
    const salt = BigInt(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
      ['bytes32', 'bytes32', 'uint256'], [ethers.id('UserRegistry'), ethers.namehash(ROOT_NAME), 0],
    )));
    const init = new ethers.Interface(ABI.userRegistryInit).encodeFunctionData('initialize', [[{ account: team.address, roleBitmap: ALL_ROLES }]]);
    addr = await step(`deploy the UserRegistry for ${ROOT_NAME}`, () => deployProxy(team, ENS.userRegistryImpl, salt, init));
    rec.root.subregistry = addr;
    saveRecord(rec);
  }
  const sub = new ethers.Contract(addr, ABI.registry, team);
  const [parent] = (await sub.getParent()) as [string, string];
  if (parent === ethers.ZeroAddress) {
    await step('link it to its parent (setParent)', async () => (await sub.setParent(ENS.ethRegistry, ROOT_LABEL)).wait());
  }
  if (!(await ethRegistry.hasRoles(BigInt(rec.root.tokenId!), REG.setSubregistry, team.address))) {
    throw new Error(`team lacks ROLE_SET_SUBREGISTRY on ${ROOT_NAME}`);
  }
  await step(`point ${ROOT_NAME} at it (setSubregistry)`, async () => (await ethRegistry.setSubregistry(BigInt(rec.root.tokenId!), addr)).wait());
  rec.root.subregistry = addr;
  saveRecord(rec);
  return sub;
}

// ---- one agent ----
async function ensureAgent(sub: ethers.Contract, label: AgentLabel, version: number) {
  const a = AGENTS.find((x) => x.label === label)!;
  const wallet = agentWallet(a.keyVar);
  const name = `${label}.${ROOT_NAME}`;
  const r = rec.agents[label] ?? { name, address: wallet.address, resolver: '' };
  r.address = wallet.address;

  if (!r.resolver) {
    r.resolver = a.ownResolver ? await step(`deploy ${name}'s own resolver`, () => deployResolver(team, version)) : rec.root.resolver!;
    rec.agents[label] = r;
    saveRecord(rec);
  }

  const onChain = (await sub.getResolver(label)) as string;
  if (onChain === ethers.ZeroAddress) {
    // Owned by the agent's key. The team's root roles on the UserRegistry still let it renew, re-point or prune.
    await step(`create ${name} (owner ${wallet.address})`, async () =>
      (await sub.register(label, wallet.address, ethers.ZeroAddress, r.resolver, REG.setResolver | REG.renew, expiry)).wait(),
    );
  } else if (onChain.toLowerCase() !== r.resolver.toLowerCase()) {
    await step(`re-point ${name} to its resolver`, async () => (await sub.setResolver(labelhash(label), r.resolver)).wait());
  }
  r.tokenId = ((await sub.getTokenId(labelhash(label))) as bigint).toString();

  if (a.ownResolver) {
    // Enhanced Access Control: the agent may write only these keys, and only on its own resolver.
    const res = new ethers.Contract(r.resolver, ABI.resolver, team);
    const setters = [
      ...DELEGATED_TEXT.map((k) => resolverIface.encodeFunctionData('setText', ['0x', k, ''])),
      ...DELEGATED_DATA.map((k) => resolverIface.encodeFunctionData('setData', ['0x', k, '0x'])),
    ];
    const keys = [...DELEGATED_TEXT, ...DELEGATED_DATA];
    for (const [i, setter] of setters.entries()) {
      const resource = BigInt(ethers.id(keys[i]!));
      const role = i < DELEGATED_TEXT.length ? 1n << 4n : 1n << 24n;
      if (await res.hasRoles(resource, role, wallet.address)) continue;
      await step(`let ${label} edit "${keys[i]}"`, async () => (await res.grantSetterRoles(setter, wallet.address)).wait());
    }
  }
  rec.agents[label] = r;
  saveRecord(rec);
}

const sub = await ensureSubregistry();
console.log(`subregistry ${await sub.getAddress()}`);

if (cmd === 'prune') {
  if (!arg) throw new Error('usage: ens:fleet prune <label>');
  await step(`prune ${arg}.${ROOT_NAME}`, async () => (await sub.unregister(labelhash(arg))).wait());
  process.exit(0);
}

const labels = cmd === 'spawn' ? [arg as AgentLabel] : AGENTS.map((a) => a.label);
for (const label of labels) {
  const version = AGENTS.findIndex((a) => a.label === label) + 1;
  await ensureAgent(sub, label, version);
}

for (const label of labels) {
  const r = rec.agents[label]!;
  console.log(`${r.name.padEnd(26)} owner ${r.address}  resolver ${r.resolver}`);
}
console.log(`balance left ${fmtEth(await provider.getBalance(team.address))} SepoliaETH`);
