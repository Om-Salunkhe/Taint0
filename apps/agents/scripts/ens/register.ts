// Step 1: register taintzero.eth on Sepolia ENSv2 with the team's own PermissionedResolver.
// Commit-reveal through the ETHRegistrar, paid in Sepolia MockUSDC (minted here; it has an open mint).
// Safe to re-run: it skips what the deployment record or the chain already shows.
//
// Run: bun run ens:register   (from apps/agents)

import { ethers } from 'ethers';
import { ABI, ENS, ROOT_LABEL, ROOT_NAME, deployResolver, fmtEth, labelhash, loadRecord, provider, saveRecord, step, teamSigner } from './lib.js';

const DURATION = 365 * 24 * 60 * 60;
const MIN_COMMIT_AGE_S = 65;

const team = teamSigner();
const rec = loadRecord(team.address);
const registrar = new ethers.Contract(ENS.ethRegistrar, ABI.registrar, team);
const registry = new ethers.Contract(ENS.ethRegistry, ABI.registry, team);
const usdc = new ethers.Contract(ENS.mockUsdc, ABI.erc20, team);

console.log(`team ${team.address}  balance ${fmtEth(await provider.getBalance(team.address))} SepoliaETH`);

const tokenId = (await registry.getTokenId(labelhash(ROOT_LABEL))) as bigint;
const owner = await registry.ownerOf(tokenId).catch(() => ethers.ZeroAddress);
if (owner.toLowerCase() === team.address.toLowerCase()) {
  console.log(`${ROOT_NAME} is already ours (token ${tokenId}); resolver ${await registry.getResolver(ROOT_LABEL)}`);
  rec.root.tokenId = tokenId.toString();
  rec.root.resolver = await registry.getResolver(ROOT_LABEL);
  delete rec.pending;
  saveRecord(rec);
  process.exit(0);
}
if (!(await registrar.isAvailable(ROOT_LABEL))) throw new Error(`${ROOT_NAME} is not available and not ours (owner ${owner})`);

// The team resolver: holds taintzero.eth's records and the rule-based agents' names.
if (!rec.root.resolver) {
  rec.root.resolver = await step('deploy the team PermissionedResolver', () => deployResolver(team, 0));
  saveRecord(rec);
}
console.log(`team resolver ${rec.root.resolver}`);

const [base, premium] = (await registrar.getRegisterPrice(ROOT_LABEL, DURATION, ENS.mockUsdc)) as [bigint, bigint];
const price = base + premium;
if ((await usdc.balanceOf(team.address)) < price) {
  await step(`mint ${ethers.formatUnits(price * 2n, 6)} MockUSDC`, async () => (await usdc.mint(team.address, price * 2n)).wait());
}
if ((await usdc.allowance(team.address, ENS.ethRegistrar)) < price) {
  await step('approve the registrar', async () => (await usdc.approve(ENS.ethRegistrar, price)).wait());
}

if (!rec.pending || rec.pending.resolver !== rec.root.resolver) {
  const secret = ethers.hexlify(ethers.randomBytes(32));
  const commitment = await registrar.makeCommitment(ROOT_LABEL, team.address, secret, ethers.ZeroAddress, rec.root.resolver, DURATION, ethers.ZeroHash);
  await step('commit', async () => (await registrar.commit(commitment)).wait());
  rec.pending = { secret, committedAt: Math.floor(Date.now() / 1000), resolver: rec.root.resolver, duration: DURATION };
  saveRecord(rec);
}

const wait = rec.pending.committedAt + MIN_COMMIT_AGE_S - Math.floor(Date.now() / 1000);
if (wait > 0) {
  console.log(`- waiting ${wait}s for the commitment to mature`);
  await new Promise((r) => setTimeout(r, wait * 1000));
}

await step(`register ${ROOT_NAME} for 1 year`, async () =>
  (await registrar.register(ROOT_LABEL, team.address, rec.pending!.secret, ethers.ZeroAddress, rec.pending!.resolver, rec.pending!.duration, ENS.mockUsdc, ethers.ZeroHash)).wait(),
);

rec.root.tokenId = ((await registry.getTokenId(labelhash(ROOT_LABEL))) as bigint).toString();
rec.root.expiresAt = Math.floor(Date.now() / 1000) + DURATION;
delete rec.pending;
saveRecord(rec);
console.log(`${ROOT_NAME} registered: owner ${await registry.ownerOf(BigInt(rec.root.tokenId))}, resolver ${await registry.getResolver(ROOT_LABEL)}`);
console.log(`balance left ${fmtEth(await provider.getBalance(team.address))} SepoliaETH`);
