import { expect } from 'chai';
import { network } from 'hardhat';
import { HTS_ADDRESS, keyOf, usd } from './helpers.js';

const { ethers, networkHelpers } = await network.create();
const P = keyOf('policy-1');

// One pool alone, with an ordinary account standing in for PolicyManager so each rule can be called directly.
async function deploy() {
  const [owner, pm, insurer, seller, stranger] = await ethers.getSigners();
  const hts = await ethers.deployContract('MockHTS');
  await networkHelpers.setCode(HTS_ADDRESS, await ethers.provider.getCode(await hts.getAddress()));
  const usdc = await ethers.deployContract('MockUSDC');
  const pool = await ethers.deployContract('InsurancePool', [await usdc.getAddress(), insurer.address, owner.address, usd(5_000), usd(2_000), 60]);
  await pool.setPolicyManager(pm.address);
  await usdc.mint(owner.address, usd(100_000));
  await usdc.approve(await pool.getAddress(), ethers.MaxUint256);
  await usdc.mint(pm.address, usd(10_000));
  return { owner, pm, insurer, seller, stranger, usdc, pool, asPm: pool.connect(pm) };
}

describe('InsurancePool', function () {
  it('reports exactly (balance, reserved) and its limits', async function () {
    const { pool, insurer } = await networkHelpers.loadFixture(deploy);
    await pool.deposit(usd(10_000));
    expect(await pool.getPoolMetrics()).to.deep.equal([usd(10_000), 0n]);
    expect(await pool.limits()).to.deep.equal([usd(5_000), usd(2_000), 60n]);
    expect(await pool.insurer()).to.equal(insurer.address);
    expect(await pool.availableToReserve()).to.equal(usd(2_000));
  });

  it('enforces the per-trade cap, the total cap and the stop line', async function () {
    const { pool, asPm } = await networkHelpers.loadFixture(deploy);
    await pool.deposit(usd(10_000));
    await expect(asPm.reserve(P, usd(2_001))).to.be.revertedWithCustomError(pool, 'AbovePerTradeLimit');
    await asPm.reserve(keyOf('a'), usd(2_000));
    await asPm.reserve(keyOf('b'), usd(2_000));
    await asPm.reserve(keyOf('c'), usd(1_000)); // 5,000 = maxTotal and 50% < 60% stop line
    await expect(asPm.reserve(keyOf('d'), 1n)).to.be.revertedWithCustomError(pool, 'AboveTotalLimit');
    await pool.setLimits(usd(100_000), usd(2_000), 55);
    await expect(asPm.reserve(keyOf('d'), usd(600))).to.be.revertedWithCustomError(pool, 'AboveStopLine');
    await expect(asPm.reserve(keyOf('a'), 1n)).to.be.revertedWithCustomError(pool, 'AlreadyReserved');
  });

  it('withdraws only what no open policy has reserved', async function () {
    const { pool, asPm, owner } = await networkHelpers.loadFixture(deploy);
    await pool.deposit(usd(10_000));
    await asPm.reserve(P, usd(2_000));
    await expect(pool.withdraw(usd(8_001), owner.address)).to.be.revertedWithCustomError(pool, 'InsufficientFree');
    await pool.withdraw(usd(8_000), owner.address);
    expect(await pool.getPoolMetrics()).to.deep.equal([usd(2_000), usd(2_000)]);
  });

  it('pays a claim out of the reservation, frees the rest, and books the receivable', async function () {
    const { pool, asPm, usdc, seller } = await networkHelpers.loadFixture(deploy);
    await pool.deposit(usd(10_000));
    await asPm.reserve(P, usd(2_000));
    await expect(asPm.pay(P, seller.address, usd(2_001))).to.be.revertedWithCustomError(pool, 'AboveReserved');
    await asPm.pay(P, seller.address, usd(500));
    expect(await usdc.balanceOf(seller.address)).to.equal(usd(500));
    expect(await pool.getPoolMetrics()).to.deep.equal([usd(9_500), 0n]);
    expect(await pool.receivable()).to.equal(usd(500));
  });

  it('counts fees and repayments only once the USDC has arrived', async function () {
    const { pool, asPm, usdc, pm, seller } = await networkHelpers.loadFixture(deploy);
    await pool.deposit(usd(10_000));
    await expect(asPm.receiveFee(P, usd(5))).to.be.revertedWithCustomError(pool, 'UnbackedAmount');
    await usdc.connect(pm).transfer(await pool.getAddress(), usd(5));
    await asPm.receiveFee(P, usd(5));
    await asPm.reserve(P, usd(100));
    await asPm.pay(P, seller.address, usd(100));
    await expect(asPm.receiveRepayment(usd(40))).to.be.revertedWithCustomError(pool, 'UnbackedAmount');
    await usdc.connect(pm).transfer(await pool.getAddress(), usd(40));
    await asPm.receiveRepayment(usd(40));
    expect([await pool.balance(), await pool.receivable()]).to.deep.equal([usd(9_945), usd(60)]);
  });

  it('lets only PolicyManager move money, and only the owner deposit, withdraw, set limits and associate', async function () {
    const { pool, stranger } = await networkHelpers.loadFixture(deploy);
    const as = pool.connect(stranger);
    for (const call of [() => as.reserve(P, 1), () => as.unreserve(P), () => as.receiveFee(P, 1), () => as.pay(P, stranger.address, 0), () => as.receiveRepayment(1), () => as.writeOff(1)]) {
      await expect(call()).to.be.revertedWithCustomError(pool, 'NotPolicyManager');
    }
    for (const call of [() => as.deposit(1), () => as.withdraw(1, stranger.address), () => as.setLimits(1, 1, 1), () => as.associateUsdc(), () => as.setPolicyManager(stranger.address)]) {
      await expect(call()).to.be.revertedWithCustomError(pool, 'OwnableUnauthorizedAccount');
    }
    await expect(pool.setLimits(1, 1, 101)).to.be.revertedWithCustomError(pool, 'InvalidLimits');
  });

  it('associates with USDC through the HTS system contract', async function () {
    const { pool, usdc } = await networkHelpers.loadFixture(deploy);
    await expect(pool.associateUsdc()).to.emit(pool, 'TokenAssociated').withArgs(await usdc.getAddress());
  });
});
