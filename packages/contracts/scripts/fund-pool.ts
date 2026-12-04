// The team (owner) deposits USDC into one insurer's pool, or splits it across all three.
//   $env:AMOUNT_USDC="20"; $env:POOL="sentinel"; npm run fund-pool   → 20 USDC into Sentinel's pool
//   $env:AMOUNT_USDC="30"; $env:POOL="all"; npm run fund-pool        → 10 USDC into each pool
// The owner account must be associated with USDC and hold the amount (faucet.circle.com, Hedera Testnet).
import { network } from 'hardhat';
import { parseUnits } from 'ethers';
import { ERC20_ABI, GAS, INSURER_NAMES, readDeployment, type InsurerName } from './lib.js';

const amountUsdc = process.env.AMOUNT_USDC;
if (!amountUsdc) throw new Error('Set AMOUNT_USDC, for example AMOUNT_USDC=20.');
const which = (process.env.POOL ?? 'all').toLowerCase();
const targets: InsurerName[] = which === 'all' ? [...INSURER_NAMES] : [which as InsurerName];
if (!targets.every((t) => INSURER_NAMES.includes(t))) throw new Error('POOL must be sentinel, vanguard, alpha or all.');

const total = parseUnits(amountUsdc, 6);
const each = total / BigInt(targets.length);
// With POOL=all, the part that doesn't divide by three goes to the last pool, so the whole amount is deposited.
const amountFor = (i: number) => (i === targets.length - 1 ? total - each * BigInt(targets.length - 1) : each);

const d = readDeployment();
const { ethers } = await network.create();
const [owner] = await ethers.getSigners();
const usdc = new ethers.Contract(d.usdc.address, ERC20_ABI, owner);

const balance = (await usdc.balanceOf(owner.address)) as bigint;
console.log(`Owner ${owner.address} holds ${ethers.formatUnits(balance, 6)} USDC`);
if (balance < total) throw new Error(`Not enough USDC. Get test USDC at faucet.circle.com (Hedera Testnet, account ID).`);

for (const [i, name] of targets.entries()) {
  const amount = amountFor(i);
  const addr = d.contracts.pools[name];
  const pool = await ethers.getContractAt('InsurancePool', addr);
  if (((await usdc.allowance(owner.address, addr)) as bigint) < amount) {
    await (await usdc.approve(addr, amount, { gasLimit: GAS.token })).wait();
  }
  await (await pool.deposit(amount, { gasLimit: GAS.token })).wait();
  const [bal, reserved] = await pool.getPoolMetrics();
  console.log(`${name}: deposited ${ethers.formatUnits(amount, 6)} USDC → balance ${ethers.formatUnits(bal, 6)}, reserved ${ethers.formatUnits(reserved, 6)}`);
}
