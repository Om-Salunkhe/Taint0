// One-off: after the v3 deploy, take the free USDC out of the v2 pools (to the owner) and stop the v2 PolicyManager and
// Escrow from consuming statements on the shared verifier. Reads deployments/v2/hedera-testnet.json.
// Ran once on 2026-12-05; kept as the record of the migration.
//   npx hardhat run scripts/retire-v2.ts --network hederaTestnet
import { readFileSync } from 'node:fs';
import { network } from 'hardhat';
import { ERC20_ABI, GAS, INSURER_NAMES, type Deployment } from './lib.js';

const v2 = JSON.parse(readFileSync(new URL('../deployments/v2/hedera-testnet.json', import.meta.url), 'utf8')) as Deployment;
const { ethers } = await network.create();
const [owner] = await ethers.getSigners();
const usdc = new ethers.Contract(v2.usdc.address, ERC20_ABI, owner);
const fmt = (v: bigint) => ethers.formatUnits(v, 6);

for (const name of INSURER_NAMES) {
  const pool = await ethers.getContractAt('InsurancePool', v2.contracts.pools[name]);
  const free = (await pool.balance()) - (await pool.reserved());
  if (free === 0n) {
    console.log(`${name}: nothing free`);
    continue;
  }
  await (await pool.withdraw(free, owner.address, { gasLimit: GAS.token })).wait();
  console.log(`${name}: withdrew ${fmt(free)} USDC`);
}

const verifier = await ethers.getContractAt('AttestationVerifier', v2.contracts.AttestationVerifier);
for (const [label, addr] of [['PolicyManager', v2.contracts.PolicyManager], ['Escrow', v2.contracts.Escrow]] as const) {
  if (await verifier.isConsumer(addr)) {
    await (await verifier.setConsumer(addr, false, { gasLimit: GAS.config })).wait();
    console.log(`verifier: v2 ${label} retired`);
  }
}
console.log(`Owner now holds ${fmt((await usdc.balanceOf(owner.address)) as bigint)} USDC`);
