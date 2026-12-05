// Read-only health check of the deployment: wiring, roles, USDC associations and each pool's numbers (and the buyer lock,
// when the deployment has one).
// Run: npm run status   (exit code 1 if anything is wrong)
import { network } from 'hardhat';
import { ERC20_ABI, INSURER_NAMES, isAssociated, readDeployment } from './lib.js';

const d = readDeployment();
const { ethers } = await network.create();
const c = d.contracts;
const verifier = await ethers.getContractAt('AttestationVerifier', c.AttestationVerifier);
const pm = await ethers.getContractAt('PolicyManager', c.PolicyManager);
const escrow = await ethers.getContractAt('Escrow', c.Escrow);
const usdc = new ethers.Contract(d.usdc.address, ERC20_ABI, ethers.provider);
const eq = (a: string, b: string | null) => !!b && a.toLowerCase() === b.toLowerCase();
const fmt = (v: bigint) => ethers.formatUnits(v, 6);

const checks: [string, boolean | undefined][] = [
  [`verifier.attester = ${d.roles.attester}`, eq(await verifier.attester(), d.roles.attester)],
  ['verifier consumer: PolicyManager', await verifier.isConsumer(c.PolicyManager)],
  ['verifier consumer: Escrow', await verifier.isConsumer(c.Escrow)],
  ['policyManager.escrow = Escrow', eq(await pm.escrow(), c.Escrow)],
  ['escrow.policyManager = PolicyManager', eq(await escrow.policyManager(), c.PolicyManager)],
  ['policyManager.recoveryAgent set', eq(await pm.recoveryAgent(), d.roles.recoveryAgent)],
  ['PolicyManager associated with USDC', await isAssociated(c.PolicyManager, d.usdc.tokenId)],
  ['Escrow associated with USDC', await isAssociated(c.Escrow, d.usdc.tokenId)],
];
for (const name of INSURER_NAMES) {
  const pool = await ethers.getContractAt('InsurancePool', c.pools[name]);
  const ins = d.roles.insurers[name];
  const info = await pm.insurers(ins.address);
  checks.push([`${name}: registered and active`, info.active && eq(info.pool, c.pools[name])]);
  checks.push([`${name}: margin ${ins.marginBps} bps`, Number(info.marginBps) === ins.marginBps]);
  checks.push([`${name}: pool.policyManager = PolicyManager`, eq(await pool.policyManager(), c.PolicyManager)]);
  checks.push([`${name}: pool associated with USDC`, await isAssociated(c.pools[name], d.usdc.tokenId)]);
  checks.push([`${name}: insurer wallet associated with USDC`, await isAssociated(ins.address, d.usdc.tokenId)]);
}
if (d.roles.recoveryAgent) checks.push(['recovery agent associated with USDC', await isAssociated(d.roles.recoveryAgent, d.usdc.tokenId)]);
const buyerLock = c.BuyerLock ? await ethers.getContractAt('BuyerLock', c.BuyerLock) : null;
if (buyerLock && c.BuyerLock) {
  checks.push(['policyManager.buyerLock = BuyerLock', eq(await pm.buyerLock(), c.BuyerLock)]);
  checks.push(['buyerLock.policyManager = PolicyManager', eq(await buyerLock.policyManager(), c.PolicyManager)]);
  checks.push(['BuyerLock associated with USDC', await isAssociated(c.BuyerLock, d.usdc.tokenId)]);
}

for (const [name, ok] of checks) console.log(`${ok ? 'OK  ' : ok === undefined ? '??  ' : 'FAIL'} ${name}`);

console.log('\nPools');
for (const name of INSURER_NAMES) {
  const pool = await ethers.getContractAt('InsurancePool', c.pools[name]);
  const [bal, reserved] = await pool.getPoolMetrics();
  const [maxTotal, maxPerTrade, stopLine] = await pool.limits();
  const u = bal === 0n ? 0 : Number((reserved * 10_000n) / bal) / 100;
  console.log(
    `  ${name.padEnd(9)} balance ${fmt(bal).padStart(10)}  reserved ${fmt(reserved).padStart(9)}  U ${u}%  owed back ${fmt(await pool.receivable())}` +
      `  limits: total ${fmt(maxTotal)}, per trade ${fmt(maxPerTrade)}, stop line ${stopLine}%  (USDC held ${fmt((await usdc.balanceOf(c.pools[name])) as bigint)})`,
  );
}
console.log('PolicyManager');
console.log(`  fees held ${fmt((await usdc.balanceOf(c.PolicyManager)) as bigint)} USDC, lock window ${await pm.lockWindow()} s, claim grace ${await pm.claimGrace()} s`);
console.log('Escrow');
console.log(`  USDC held ${fmt((await usdc.balanceOf(c.Escrow)) as bigint)}, max payment window ${await escrow.maxPaymentWindow()} s`);
if (buyerLock && c.BuyerLock) {
  console.log('BuyerLock');
  console.log(
    `  USDC held ${fmt((await usdc.balanceOf(c.BuyerLock)) as bigint)} (accounted ${fmt(await buyerLock.accounted())}), ` +
      `max lock ${await pm.maxLockBps()} bps, review period ${await buyerLock.reviewPeriod()} s`,
  );
}

if (checks.some(([, ok]) => ok !== true)) process.exitCode = 1;
