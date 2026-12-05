// Deploys and wires Taint Zero v3 (v2 + buyer lock) on Hedera testnet, then writes deployments/hedera-testnet.json and
// the ABIs. Run: npm run deploy   (see DEPLOY.md for the inputs)
//
//   1. AttestationVerifier (trusts the evidence service's signer), or reuse VERIFIER_ADDRESS
//   2. InsurancePool × 3 (Sentinel, Vanguard, Alpha), owned by the deployer (the team)
//   3. PolicyManager   4. Escrow   4b. BuyerLock
//   5. wire: verifier consumers, pools → PolicyManager, PolicyManager → Escrow, BuyerLock and recovery agent
//   6. register the insurers with their pools and margins
//   7. associate the six contracts with USDC   8. write the deployment file
import { network } from 'hardhat';
import { getAddress, parseUnits } from 'ethers';
import {
  GAS,
  INSURER_NAMES,
  TESTNET_USDC,
  exportAbi,
  hashscan,
  isAssociated,
  listEnv,
  tokenIdOf,
  waitForAssociation,
  writeDeployment,
  type InsurerName,
} from './lib.js';

const evidenceUrl = process.env.EVIDENCE_URL ?? 'http://localhost:4000';
const usdcAddress = getAddress(process.env.USDC_ADDRESS ?? TESTNET_USDC);
const insurerAddrs = listEnv('INSURER_ADDRESSES').map((a) => getAddress(a));
if (insurerAddrs.length !== 3) throw new Error('Set INSURER_ADDRESSES to three addresses, in order: Sentinel, Vanguard, Alpha.');
const recoveryAgent = process.env.RECOVERY_AGENT ? getAddress(process.env.RECOVERY_AGENT) : null;
const margins = (process.env.MARGINS_BPS ?? '10,20,5').split(',').map(Number);
const stopLines = (process.env.STOP_LINES_PCT ?? '60,75,85').split(',').map(Number);
const maxTotalUsdc = process.env.POOL_MAX_TOTAL_USDC ?? '1000';
const maxPerTradeUsdc = process.env.POOL_MAX_PER_TRADE_USDC ?? '100';
const maxPaymentWindow = Number(process.env.MAX_PAYMENT_WINDOW_SECONDS ?? 2 * 3600);
const reviewPeriod = Number(process.env.REVIEW_PERIOD_SECONDS ?? 14 * 24 * 3600);
const maxLockBps = Number(process.env.MAX_LOCK_BPS ?? 3000);
const reuseVerifier = process.env.VERIFIER_ADDRESS ? getAddress(process.env.VERIFIER_ADDRESS) : null;

// Check every input before deploying anything, so a typo can't leave a half-finished deployment.
const threeWhole = (name: string, v: number[], max: number) => {
  if (v.length !== 3 || !v.every((n) => Number.isInteger(n) && n >= 0 && n <= max)) {
    throw new Error(`Set ${name} to three whole numbers from 0 to ${max}, in order: Sentinel, Vanguard, Alpha.`);
  }
};
threeWhole('MARGINS_BPS', margins, 1000);
threeWhole('STOP_LINES_PCT', stopLines, 100);
if (stopLines.includes(0)) throw new Error('STOP_LINES_PCT values must be 1 to 100.');
if (!Number.isInteger(maxPaymentWindow) || maxPaymentWindow <= 0) throw new Error('MAX_PAYMENT_WINDOW_SECONDS must be a whole number above 0.');
if (!Number.isInteger(reviewPeriod) || reviewPeriod <= 0) throw new Error('REVIEW_PERIOD_SECONDS must be a whole number above 0.');
if (!Number.isInteger(maxLockBps) || maxLockBps < 0 || maxLockBps > 10_000) throw new Error('MAX_LOCK_BPS must be a whole number from 0 to 10000.');
for (const [name, v] of [['POOL_MAX_TOTAL_USDC', maxTotalUsdc], ['POOL_MAX_PER_TRADE_USDC', maxPerTradeUsdc]]) {
  if (!/^\d+(\.\d{1,6})?$/.test(v) || Number(v) <= 0) throw new Error(`Set ${name} to a USDC amount above 0.`);
}

async function attesterAddress(): Promise<string> {
  if (process.env.ATTESTER_ADDRESS) return getAddress(process.env.ATTESTER_ADDRESS);
  const res = await fetch(`${evidenceUrl}/v1/attester`);
  if (!res.ok) throw new Error(`GET ${evidenceUrl}/v1/attester returned ${res.status}. Start the evidence service or set ATTESTER_ADDRESS.`);
  return getAddress(((await res.json()) as { signer: string }).signer);
}

const { ethers } = await network.create();
const [deployer] = await ethers.getSigners();
const { chainId } = await ethers.provider.getNetwork();
const onHedera = chainId === 296n;
const attester = await attesterAddress();
const tokenId = tokenIdOf(usdcAddress);

console.log(`Network chain ${chainId}, deployer ${deployer.address}`);
console.log(`Balance: ${ethers.formatEther(await ethers.provider.getBalance(deployer.address))} HBAR`);
console.log(`Attester: ${attester}   USDC: ${usdcAddress} (${tokenId})`);
if (!recoveryAgent) console.warn('RECOVERY_AGENT is empty: set it later with policyManager.setRecoveryAgent.');

const send = async (label: string, tx: Promise<{ wait: () => Promise<unknown> }>) => {
  process.stdout.write(`- ${label} … `);
  await (await tx).wait();
  console.log('done');
};

// 1–4. Deploy
console.log('\n1. AttestationVerifier');
const verifier = reuseVerifier
  ? await ethers.getContractAt('AttestationVerifier', reuseVerifier)
  : await (await ethers.deployContract('AttestationVerifier', [attester, deployer.address], { gasLimit: GAS.deployVerifier })).waitForDeployment();
const verifierAddr = await verifier.getAddress();
if (reuseVerifier) {
  // The evidence service keeps signing for this verifier; it must trust the same attester and be ours to wire.
  if (getAddress(await verifier.owner()) !== deployer.address) throw new Error(`VERIFIER_ADDRESS is owned by ${await verifier.owner()}, not the deployer.`);
  if (getAddress(await verifier.attester()) !== attester) throw new Error(`VERIFIER_ADDRESS trusts ${await verifier.attester()}, not the evidence service's ${attester}.`);
  console.log(`   reusing ${verifierAddr}`);
} else {
  console.log(`   ${verifierAddr}`);
}

console.log('2. InsurancePools');
const pools = {} as Record<InsurerName, Awaited<ReturnType<typeof deployPool>>>;
async function deployPool(i: number) {
  const args = [usdcAddress, insurerAddrs[i]!, deployer.address, parseUnits(maxTotalUsdc, 6), parseUnits(maxPerTradeUsdc, 6), stopLines[i]!] as const;
  return (await ethers.deployContract('InsurancePool', [...args], { gasLimit: GAS.deployPool })).waitForDeployment();
}
for (const [i, name] of INSURER_NAMES.entries()) {
  pools[name] = await deployPool(i);
  console.log(`   ${name}: ${await pools[name].getAddress()}`);
}

console.log('3. PolicyManager');
const pm = await (await ethers.deployContract('PolicyManager', [usdcAddress, verifierAddr, deployer.address], { gasLimit: GAS.deployPolicyManager })).waitForDeployment();
const pmAddr = await pm.getAddress();
console.log(`   ${pmAddr}`);

console.log('4. Escrow');
const escrow = await (await ethers.deployContract('Escrow', [usdcAddress, verifierAddr, pmAddr, deployer.address, maxPaymentWindow], { gasLimit: GAS.deployEscrow })).waitForDeployment();
const escrowAddr = await escrow.getAddress();
console.log(`   ${escrowAddr}`);

console.log('4b. BuyerLock');
const buyerLock = await (await ethers.deployContract('BuyerLock', [usdcAddress, pmAddr, deployer.address, reviewPeriod], { gasLimit: GAS.deployBuyerLock })).waitForDeployment();
const buyerLockAddr = await buyerLock.getAddress();
console.log(`   ${buyerLockAddr}`);

// 5–6. Wire and register
console.log('5. Wiring');
await send('verifier.setConsumer(PolicyManager)', verifier.setConsumer(pmAddr, true, { gasLimit: GAS.config }));
await send('verifier.setConsumer(Escrow)', verifier.setConsumer(escrowAddr, true, { gasLimit: GAS.config }));
for (const name of INSURER_NAMES) await send(`${name} pool.setPolicyManager`, pools[name].setPolicyManager(pmAddr, { gasLimit: GAS.config }));
await send('policyManager.setEscrow', pm.setEscrow(escrowAddr, { gasLimit: GAS.config }));
await send('policyManager.setBuyerLock', pm.setBuyerLock(buyerLockAddr, { gasLimit: GAS.config }));
if (maxLockBps !== Number(await pm.maxLockBps())) await send(`policyManager.setMaxLockBps(${maxLockBps})`, pm.setMaxLockBps(maxLockBps, { gasLimit: GAS.config }));
if (recoveryAgent) await send('policyManager.setRecoveryAgent', pm.setRecoveryAgent(recoveryAgent, { gasLimit: GAS.config }));

console.log('6. Insurers');
for (const [i, name] of INSURER_NAMES.entries()) {
  await send(`registerInsurer(${name}, margin ${margins[i]} bps)`, pm.registerInsurer(insurerAddrs[i]!, await pools[name].getAddress(), margins[i]!, { gasLimit: GAS.config }));
}

// 7. Associate with USDC (skipped when the mirror node already shows it; skipped off Hedera, which has no HTS)
console.log('7. Associating with USDC');
if (!onHedera) console.log('- not Hedera (chain 296): skipped');
const associating = [
  ...INSURER_NAMES.map((n) => [`${n} pool`, pools[n]] as const),
  ['PolicyManager', pm] as const,
  ['Escrow', escrow] as const,
  ['BuyerLock', buyerLock] as const,
];
for (const [label, c] of onHedera ? associating : []) {
  const address = await c.getAddress();
  if (await isAssociated(address, tokenId)) {
    console.log(`- ${label} already associated`);
    continue;
  }
  await send(`${label}.associateUsdc`, c.associateUsdc({ gasLimit: GAS.associate }));
  if (!(await waitForAssociation(address, tokenId))) console.warn(`  ! The mirror node doesn't show ${label}'s association yet. Check with npm run status.`);
}

// 8. Deployment file and ABIs
const quoteTypes = {
  Quote: [
    { name: 'tradeId', type: 'string' },
    { name: 'insurer', type: 'address' },
    { name: 'seller', type: 'address' },
    { name: 'tradeMicroUsdc', type: 'uint64' },
    { name: 'tradePaise', type: 'uint64' },
    { name: 'expiresAt', type: 'uint64' },
    { name: 'offers', type: 'Offer[]' },
  ],
  Offer: [
    { name: 'coverPct', type: 'uint16' },
    { name: 'feeBps', type: 'uint32' },
    { name: 'shareBps', type: 'uint32' },
    { name: 'startRateBps', type: 'uint32' },
    { name: 'lockBps', type: 'uint16' },
  ],
};
const poolAddrs = Object.fromEntries(await Promise.all(INSURER_NAMES.map(async (n) => [n, await pools[n].getAddress()]))) as Record<InsurerName, string>;
const file = writeDeployment({
  network: 'hederaTestnet',
  chainId: Number(chainId),
  deployedAt: new Date().toISOString(),
  deployer: deployer.address,
  usdc: { address: usdcAddress, tokenId, decimals: 6 },
  contracts: { AttestationVerifier: verifierAddr, PolicyManager: pmAddr, Escrow: escrowAddr, BuyerLock: buyerLockAddr, pools: poolAddrs },
  roles: {
    owner: deployer.address,
    attester,
    insurers: Object.fromEntries(
      INSURER_NAMES.map((n, i) => [n, { address: insurerAddrs[i]!, ens: `${n}.taintzero.eth`, marginBps: margins[i]! }]),
    ) as Record<InsurerName, { address: string; ens: string; marginBps: number }>,
    recoveryAgent,
  },
  settings: {
    pools: Object.fromEntries(INSURER_NAMES.map((n, i) => [n, { maxTotalUsdc, maxPerTradeUsdc, stopLinePct: stopLines[i]! }])) as Record<
      InsurerName,
      { maxTotalUsdc: string; maxPerTradeUsdc: string; stopLinePct: number }
    >,
    maxPaymentWindowSeconds: maxPaymentWindow,
    lockWindowSeconds: Number(await pm.lockWindow()),
    claimGraceSeconds: Number(await pm.claimGrace()),
    coverDurationSeconds: { min: Number(await pm.minCoverDuration()), max: Number(await pm.maxCoverDuration()) },
    maxLockBps: Number(await pm.maxLockBps()),
    reviewPeriodSeconds: Number(await buyerLock.reviewPeriod()),
  },
  eip712: {
    attester: {
      domain: { name: 'TaintZero Attester', version: '1', chainId: Number(chainId), verifyingContract: verifierAddr },
      note: 'Signed by the evidence service. Types: GET /v1/attester (types, walletPass.types, hold.types).',
    },
    quote: {
      domain: { name: 'TaintZero Quote', version: '1', chainId: Number(chainId), verifyingContract: pmAddr },
      types: quoteTypes,
      primaryType: 'Quote',
    },
  },
  abis: Object.fromEntries(['AttestationVerifier', 'InsurancePool', 'PolicyManager', 'Escrow', 'BuyerLock'].map((n) => [n, exportAbi(n)])),
});

console.log(`\nDone. Wrote ${file} and deployments/abi/*.json`);
console.log(`  AttestationVerifier ${hashscan(verifierAddr)}`);
for (const n of INSURER_NAMES) console.log(`  ${n.padEnd(19)} ${hashscan(poolAddrs[n])}`);
console.log(`  PolicyManager       ${hashscan(pmAddr)}`);
console.log(`  Escrow              ${hashscan(escrowAddr)}`);
console.log(`  BuyerLock           ${hashscan(buyerLockAddr)}`);
console.log('\nNext:');
console.log(
  reuseVerifier
    ? '  1. The verifier is unchanged: apps/evidence/.env needs no change. Retire the old PolicyManager and Escrow with verifier.setConsumer(<old>, false).'
    : `  1. apps/evidence/.env: ATTESTER_VERIFYING_CONTRACT=${verifierAddr}, then restart the evidence service.`,
);
console.log(`  2. $env:VERIFIER_ADDRESS="${verifierAddr}"; npm run crosscheck`);
console.log('  3. $env:AMOUNT_USDC="<n>"; $env:POOL="all"; npm run fund-pool');
console.log('  4. npm run status');
console.log(`  5. apps/agents/.env: ESCROW_ADDRESS=${escrowAddr} POLICY_MANAGER_ADDRESS=${pmAddr} BUYER_LOCK_ADDRESS=${buyerLockAddr}`);
console.log(`     SENTINEL_POOL_ADDRESS=${poolAddrs.sentinel} VANGUARD_POOL_ADDRESS=${poolAddrs.vanguard} ALPHA_POOL_ADDRESS=${poolAddrs.alpha}`);
