// Creates the agents' Hedera testnet accounts from the deployer, funds them, and associates them with USDC.
// Run: npm run create-agents
//
// For each agent (3 insurers, recovery, seller, buyer) it:
//   1. makes a new ECDSA key,
//   2. sends it HBAR from the deployer: Hedera creates the account on first receipt (HIP-583),
//   3. has the new account associate itself with USDC (its first transaction).
// Keys are written to agents.local.json (gitignored) and never printed. Running it again skips agents already
// in the file, and retries any association that didn't go through.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { network } from 'hardhat';
import { Wallet, parseEther } from 'ethers';
import { GAS, TESTNET_USDC, entityIdOf, isAssociated, tokenIdOf, waitForAssociation } from './lib.js';

const AGENTS = ['insurer-a', 'insurer-b', 'insurer-c', 'recovery', 'seller', 'buyer'] as const;
const FUND_HBAR = process.env.AGENT_HBAR ?? '10';
const FILE = new URL('../agents.local.json', import.meta.url);
const usdcAddress = process.env.USDC_ADDRESS ?? TESTNET_USDC;
const tokenId = tokenIdOf(usdcAddress);

type Agent = { name: string; address: string; accountId?: string; privateKey: string };
const saved: Agent[] = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : [];
const save = () => writeFileSync(FILE, JSON.stringify(saved, null, 2) + '\n');

const { ethers } = await network.create();
const [deployer] = await ethers.getSigners();
console.log(`Deployer ${deployer.address}: ${ethers.formatEther(await ethers.provider.getBalance(deployer.address))} HBAR`);

for (const name of AGENTS) {
  let agent = saved.find((a) => a.name === name);
  if (!agent) {
    const w = Wallet.createRandom();
    agent = { name, address: w.address, privateKey: w.privateKey };
    saved.push(agent);
    save(); // keep the key before any HBAR moves
    process.stdout.write(`${name}: funding ${FUND_HBAR} HBAR … `);
    await (await deployer.sendTransaction({ to: agent.address, value: parseEther(FUND_HBAR) })).wait();
    console.log('done');
  }
  agent.accountId ??= await entityIdOf(agent.address);
  save();

  if (await isAssociated(agent.address, tokenId)) {
    console.log(`${name}: ${agent.address} (${agent.accountId ?? 'id pending'}) already associated with USDC`);
    continue;
  }
  try {
    const signer = new Wallet(agent.privateKey, ethers.provider);
    const token = new ethers.Contract(usdcAddress, ['function associate() returns (uint256)'], signer);
    await (await token.associate({ gasLimit: GAS.associate })).wait();
    const ok = await waitForAssociation(agent.address, tokenId);
    agent.accountId ??= await entityIdOf(agent.address);
    save();
    console.log(`${name}: ${agent.address} (${agent.accountId ?? 'id pending'}) ${ok ? 'associated with USDC' : 'association sent; mirror node not showing it yet'}`);
  } catch (err) {
    console.log(`${name}: association failed (${(err as Error).message.split('\n')[0]}). Run npm run create-agents again.`);
  }
}

const addr = (n: string) => saved.find((a) => a.name === n)!.address;
console.log('\nKeys are in packages/contracts/agents.local.json (gitignored). Give each builder only their own key.');
console.log('For the deploy, paste these two lines into PowerShell:');
console.log(`$env:INSURER_ADDRESSES="${addr('insurer-a')},${addr('insurer-b')},${addr('insurer-c')}"`);
console.log(`$env:RECOVERY_AGENT="${addr('recovery')}"`);
