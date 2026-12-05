// The buyer lock and the buyer verdict (docs/BUYER_LOCK_INTERFACE.md): Escrow keeps lockBps of the trade back at
// release, BuyerLock pays a claim from it first, and the buyer's money waits on a review before it goes back.
import { expect } from 'chai';
import { network } from 'hardhat';
import { ZeroHash, id } from 'ethers';
import { DAY, TRADE, deployAll, keyOf, usd } from './helpers.js';

const conn = await network.create();
const { networkHelpers } = conn;
const fixture = () => deployAll(conn);

const D = { None: 0n, Pending: 1n, Returned: 2n, Forfeited: 3n } as const;
const PStatus = { Active: 3n, Claimed: 4n, Closed: 5n } as const;
const GRACE = 3 * DAY;
const REVIEW = 14 * DAY;
const T = 'lock-001';
const K = keyOf(T);
const EVIDENCE = id('evidence-pack');
/** ₹8,500 paise per USDC at the default trade rate (₹85,000 = 1000 USDC). */
const paiseFor = (usdc: number) => BigInt(usdc) * 8_500n;

type F = Awaited<ReturnType<typeof fixture>>;

/** Sentinel 50%, Vanguard 30%, Alpha 20% at 100% cover, each offer with its own lockBps. */
const lockPicks = async (f: F, t: string, locks: [number, number, number] = [2_000, 2_000, 2_000]) => [
  await f.pick(t, 'sentinel', 5_000, 1, {}, undefined, locks[0]),
  await f.pick(t, 'vanguard', 3_000, 1, {}, undefined, locks[1]),
  await f.pick(t, 'alpha', 2_000, 1, {}, undefined, locks[2]),
];

/** A released trade with a 20% lock (200 USDC of 1000). */
async function lockedTrade(f: F, t = T, locks?: [number, number, number]) {
  await f.active(t, await lockPicks(f, t, locks));
}

async function claim(f: F, usdcHeld: number, t = T) {
  const h = await f.hold(t, { amountPaise: paiseFor(usdcHeld) });
  return f.pm.connect(f.seller).claim(t, h.statement, h.signature);
}

async function pastClaimWindow(f: F, t = T) {
  const p = await f.pm.getPolicy(t);
  await networkHelpers.time.increaseTo(Number(p.endsAt) + GRACE + 1);
}

async function poolState(f: F) {
  const out: Record<string, { balance: bigint; receivable: bigint; reserved: bigint }> = {};
  for (const [name, pool] of Object.entries(f.pools)) {
    out[name] = { balance: await pool.balance(), receivable: await pool.receivable(), reserved: await pool.reservedOf(K) };
  }
  return out;
}

/** USDC held by BuyerLock = locked + held + buyerOwed, for the trades and wallets given. */
async function expectInvariant(f: F, keys: string[] = [K], wallets: string[] = [f.buyer.address]) {
  let sum = 0n;
  for (const k of keys) {
    const l = await f.buyerLock.getLock(k);
    sum += l.locked + l.held;
  }
  for (const w of wallets) sum += await f.buyerLock.buyerOwed(w);
  const bal = await f.usdc.balanceOf(await f.buyerLock.getAddress());
  expect(bal).to.equal(sum, 'USDC held = locked + held + buyerOwed');
  expect(await f.buyerLock.accounted()).to.equal(sum);
}

describe('BuyerLock (buyer lock and verdict)', function () {
  describe('lock at release', function () {
    it('keeps lockBps of the trade back from the buyer and holds it in BuyerLock', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await f.create(T, await lockPicks(f, T));
      await f.lock(T);
      const before = await f.usdc.balanceOf(f.buyer.address);
      const pay = await f.payment(T);
      await expect(f.escrow.connect(f.buyer).release(T, pay.statement, pay.signature))
        .to.emit(f.buyerLock, 'LockHeld').withArgs(K, f.buyer.address, usd(200))
        .and.to.emit(f.escrow, 'Released').withArgs(K, f.buyer.address, usd(800), id(`utr-${T}`));
      expect((await f.usdc.balanceOf(f.buyer.address)) - before).to.equal(usd(800));
      expect(await f.pm.lockBpsOf(K)).to.equal(2_000);
      const [amount, releasableAt] = await f.buyerLock.lockedOf(T);
      const p = await f.pm.getPolicy(T);
      expect([amount, releasableAt]).to.deep.equal([usd(200), p.endsAt + BigInt(GRACE) + 1n]);
      await expectInvariant(f);
    });

    it('applies the highest lock among the picks', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f, T, [1_000, 2_500, 0]);
      expect(await f.pm.lockBpsOf(K)).to.equal(2_500);
      expect((await f.buyerLock.getLock(K)).locked).to.equal(usd(250));
    });

    it('refuses an offer above maxLockBps, and the owner can change the cap', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      expect(await f.pm.maxLockBps()).to.equal(3_000);
      const picks = await lockPicks(f, T, [2_000, 3_001, 2_000]);
      await expect(f.create(T, picks)).to.be.revertedWithCustomError(f.pm, 'PickRejected').withArgs(1, 13);
      await expect(f.pm.connect(f.stranger).setMaxLockBps(5_000)).to.be.revertedWithCustomError(f.pm, 'OwnableUnauthorizedAccount');
      await expect(f.pm.setMaxLockBps(10_001)).to.be.revertedWithCustomError(f.pm, 'InvalidSettings');
      await f.pm.setMaxLockBps(5_000);
      await f.create(T, await lockPicks(f, T, [2_000, 3_001, 2_000]));
      expect(await f.pm.lockBpsOf(K)).to.equal(3_001);
    });

    it('lockBps = 0 sends the whole amount and never touches BuyerLock', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      const before = await f.usdc.balanceOf(f.buyer.address);
      await f.active(T);
      expect((await f.usdc.balanceOf(f.buyer.address)) - before).to.equal(TRADE);
      expect(await f.usdc.balanceOf(await f.buyerLock.getAddress())).to.equal(0);
    });

    it('a refund or expiry never creates a lock: the seller gets the whole amount back', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await f.create(T, await lockPicks(f, T));
      await f.lock(T);
      const before = await f.usdc.balanceOf(f.seller.address);
      await networkHelpers.time.increase(2 * 3600);
      await f.escrow.expire(T);
      expect((await f.usdc.balanceOf(f.seller.address)) - before).to.equal(TRADE + usd('10.1'));
      expect(await f.usdc.balanceOf(await f.buyerLock.getAddress())).to.equal(0);
    });
  });

  describe('claim from the lock first', function () {
    it('a claim smaller than the lock: all from the lock, every pool freed, the rest held, a review opens', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      const pools0 = await poolState(f);
      const before = await f.usdc.balanceOf(f.seller.address);
      await expect(claim(f, 150))
        .to.emit(f.buyerLock, 'LockUsed').withArgs(K, f.seller.address, usd(150))
        .and.to.emit(f.buyerLock, 'ReviewOpened');
      expect((await f.usdc.balanceOf(f.seller.address)) - before).to.equal(usd(150));
      const pools1 = await poolState(f);
      for (const name of ['sentinel', 'vanguard', 'alpha']) {
        expect(pools1[name]!.balance).to.equal(pools0[name]!.balance, `${name} paid nothing`);
        expect(pools1[name]!.reserved).to.equal(0, `${name} reservation freed`);
        expect(pools1[name]!.receivable).to.equal(0);
      }
      const l = await f.buyerLock.getLock(K);
      expect([l.locked, l.held, l.state]).to.deep.equal([0n, usd(50), D.Pending]);
      expect(await f.pm.debtOf(f.seller.address)).to.equal(usd(150));
      expect(await f.pm.buyerDebt(K)).to.equal(usd(150));
      expect(await f.pm.policyDebt(K)).to.equal(usd(150));
      await expectInvariant(f);
    });

    it('a claim equal to the lock leaves nothing held', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      await claim(f, 200);
      const l = await f.buyerLock.getLock(K);
      expect([l.locked, l.held]).to.deep.equal([0n, 0n]);
      expect(await f.pm.buyerDebt(K)).to.equal(usd(200));
    });

    it('a claim larger than the lock: the lock, then the pools by share; the seller owes the whole payout', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      const before = await f.usdc.balanceOf(f.seller.address);
      await claim(f, 600);
      expect((await f.usdc.balanceOf(f.seller.address)) - before).to.equal(usd(600));
      const pools = await poolState(f);
      expect([pools.sentinel!.receivable, pools.vanguard!.receivable, pools.alpha!.receivable]).to.deep.equal([usd(200), usd(120), usd(80)]);
      expect(await f.pm.debtOf(f.seller.address)).to.equal(usd(600));
      expect(await f.pm.buyerDebt(K)).to.equal(usd(200));
      expect((await f.pm.shareDebt(K, 0)) + (await f.pm.shareDebt(K, 1)) + (await f.pm.shareDebt(K, 2))).to.equal(usd(400));
      expect((await f.pm.getPolicy(T)).claimPaid).to.equal(usd(600));
      await expectInvariant(f);
    });

    it('a seller with only buyer debt cannot insure a new trade', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      await claim(f, 100);
      await expect(f.create('lock-002')).to.be.revertedWithCustomError(f.pm, 'SellerHasDebt');
    });
  });

  describe('repay and write-off', function () {
    it('repays the buyer first; during a review it is held, not credited; pools only get their own part', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      await claim(f, 600);
      await expect(f.pm.connect(f.seller).repay(usd(150))).to.emit(f.buyerLock, 'LockRepaid').withArgs(K, f.buyer.address, usd(150));
      expect(await f.pm.buyerDebt(K)).to.equal(usd(50));
      expect(await f.buyerLock.heldOf(K)).to.equal(usd(150));
      expect(await f.buyerLock.buyerOwed(f.buyer.address)).to.equal(0);
      expect(await f.pools.sentinel.receivable()).to.equal(usd(200), 'pools untouched while the buyer is owed');
      await expectInvariant(f);

      await f.pm.connect(f.seller).repay(usd(250)); // 50 buyer, 200 pools
      expect(await f.pm.buyerDebt(K)).to.equal(0);
      expect(await f.buyerLock.heldOf(K)).to.equal(usd(200));
      expect(await f.pools.sentinel.receivable()).to.equal(usd(100));
      expect(await f.pools.vanguard.receivable()).to.equal(usd(60));
      expect(await f.pools.alpha.receivable()).to.equal(usd(40));
      expect(await f.pm.debtOf(f.seller.address)).to.equal(usd(200));
      await expectInvariant(f);
    });

    it('a write-off clears both kinds of debt; the buyer gets nothing more back', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      await claim(f, 600);
      await f.pm.connect(f.recovery).writeOff(T, EVIDENCE);
      await f.pm.confirmWriteOff(T);
      expect([await f.pm.policyDebt(K), await f.pm.buyerDebt(K), await f.pm.debtOf(f.seller.address)]).to.deep.equal([0n, 0n, 0n]);
      expect(await f.pools.sentinel.receivable()).to.equal(0);
      await expectInvariant(f);
    });
  });

  describe('verdict', function () {
    it('finalizeReview fails before the deadline and returns after it, even with a proposal waiting', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      await claim(f, 150);
      await f.buyerLock.connect(f.recovery).proposeForfeit(T, EVIDENCE);
      await expect(f.buyerLock.finalizeReview(T)).to.be.revertedWithCustomError(f.buyerLock, 'DeadlineNotPassed');
      await networkHelpers.time.increase(REVIEW + 1);
      await expect(f.buyerLock.connect(f.stranger).finalizeReview(T))
        .to.emit(f.buyerLock, 'ReviewDecided').withArgs(K, D.Returned, usd(50))
        .and.to.emit(f.buyerLock, 'BuyerCredited').withArgs(K, f.buyer.address, usd(50));
      expect(await f.buyerLock.buyerOwed(f.buyer.address)).to.equal(usd(50));
      await expect(f.buyerLock.finalizeReview(T)).to.be.revertedWithCustomError(f.buyerLock, 'WrongState');
      await expect(f.buyerLock.confirmReturn(T)).to.be.revertedWithCustomError(f.buyerLock, 'WrongState');

      // After Returned, a repayment is credited straight to the buyer.
      await f.pm.connect(f.seller).repay(usd(150));
      expect(await f.buyerLock.buyerOwed(f.buyer.address)).to.equal(usd(200));
      await expectInvariant(f);

      const before = await f.usdc.balanceOf(f.buyer.address);
      await expect(f.buyerLock.connect(f.buyer).withdrawBuyer(f.buyer.address)).to.emit(f.buyerLock, 'BuyerWithdrawn').withArgs(f.buyer.address, f.buyer.address, usd(200));
      expect((await f.usdc.balanceOf(f.buyer.address)) - before).to.equal(usd(200));
      await expect(f.buyerLock.connect(f.buyer).withdrawBuyer(f.buyer.address)).to.be.revertedWithCustomError(f.buyerLock, 'ZeroAmount');
      await expectInvariant(f);
    });

    it('confirmForfeit needs a proposal, the owner and the deadline', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      await claim(f, 150);
      await expect(f.buyerLock.confirmForfeit(T)).to.be.revertedWithCustomError(f.buyerLock, 'NoProposal');
      await expect(f.buyerLock.connect(f.stranger).proposeForfeit(T, EVIDENCE)).to.be.revertedWithCustomError(f.buyerLock, 'NotRecoveryAgent');
      await f.buyerLock.connect(f.recovery).proposeForfeit(T, EVIDENCE);
      await expect(f.buyerLock.connect(f.recovery).confirmForfeit(T)).to.be.revertedWithCustomError(f.buyerLock, 'OwnableUnauthorizedAccount');
      await networkHelpers.time.increase(REVIEW + 1);
      await expect(f.buyerLock.confirmForfeit(T)).to.be.revertedWithCustomError(f.buyerLock, 'DeadlinePassed');
    });

    it('a forfeit sends what is held to the pools by share, raising balance and leaving receivable; later repayments follow', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      await claim(f, 600);
      await f.pm.connect(f.seller).repay(usd(100)); // held 100
      const pools0 = await poolState(f);
      await f.buyerLock.connect(f.recovery).proposeForfeit(T, EVIDENCE);
      await expect(f.buyerLock.confirmForfeit(T)).to.emit(f.buyerLock, 'ReviewDecided').withArgs(K, D.Forfeited, usd(100));
      const pools1 = await poolState(f);
      expect(pools1.sentinel!.balance - pools0.sentinel!.balance).to.equal(usd(50));
      expect(pools1.vanguard!.balance - pools0.vanguard!.balance).to.equal(usd(30));
      expect(pools1.alpha!.balance - pools0.alpha!.balance).to.equal(usd(20));
      expect(pools1.sentinel!.receivable).to.equal(pools0.sentinel!.receivable);
      await expect(f.buyerLock.confirmReturn(T)).to.be.revertedWithCustomError(f.buyerLock, 'WrongState');
      await expectInvariant(f);

      // The buyer's remaining 100 now goes to the pools as a forfeit; the pools' own 400 lowers receivable.
      await f.pm.connect(f.seller).repay(usd(500));
      const pools2 = await poolState(f);
      expect(pools2.sentinel!.balance - pools1.sentinel!.balance).to.equal(usd(250));
      expect(pools2.sentinel!.receivable).to.equal(0);
      expect(await f.buyerLock.buyerOwed(f.buyer.address)).to.equal(0);
      expect(await f.usdc.balanceOf(await f.pm.getAddress())).to.equal(usd('1.2'), 'only unclaimed margins stay in PolicyManager');
      await expectInvariant(f);
    });

    it('a claim after a Forfeited review is paid by the pools alone and opens nothing', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      await f.buyerLock.connect(f.recovery).openReview(T, EVIDENCE);
      await f.buyerLock.connect(f.recovery).proposeForfeit(T, EVIDENCE);
      const pools0 = await poolState(f);
      await f.buyerLock.confirmForfeit(T); // no claim: the 200 lock goes to the pools at once
      const pools1 = await poolState(f);
      expect(pools1.sentinel!.balance - pools0.sentinel!.balance).to.equal(usd(100));
      await claim(f, 300);
      expect(await f.pm.buyerDebt(K)).to.equal(0);
      expect((await f.buyerLock.getLock(K)).state).to.equal(D.Forfeited);
      expect(await f.pools.sentinel.receivable()).to.equal(usd(150));
      await expectInvariant(f);
    });

    it('a claim after a Returned review opens a new one; a claim during an open review gets a new deadline', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      await f.buyerLock.connect(f.recovery).openReview(T, EVIDENCE);
      await f.buyerLock.confirmReturn(T);
      expect((await f.buyerLock.getLock(K)).locked).to.equal(usd(200), 'a return with no claim keeps the lock for releaseLocked');
      await claim(f, 100);
      const [state] = await f.buyerLock.reviewOf(T);
      expect(state).to.equal(D.Pending);

      const g = await networkHelpers.loadFixture(fixture);
      await lockedTrade(g);
      await g.buyerLock.connect(g.recovery).openReview(T, EVIDENCE);
      await g.buyerLock.connect(g.recovery).proposeForfeit(T, EVIDENCE);
      const [, firstDeadline] = await g.buyerLock.reviewOf(T);
      await networkHelpers.time.increase(DAY);
      await claim(g, 100);
      const [s, secondDeadline, proposal] = await g.buyerLock.reviewOf(T);
      expect(s).to.equal(D.Pending);
      expect(secondDeadline).to.be.greaterThan(firstDeadline);
      expect(proposal).to.equal(ZeroHash, 'the fresh review drops the old proposal');
    });
  });

  describe('releaseLocked and openReview', function () {
    it('releases an unused lock only after the claim window, before or after close, once', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      await expect(f.buyerLock.releaseLocked(T)).to.be.revertedWithCustomError(f.buyerLock, 'NotReleasable');
      const p = await f.pm.getPolicy(T);
      await networkHelpers.time.setNextBlockTimestamp(Number(p.endsAt) + GRACE); // the last claim second
      await expect(f.buyerLock.releaseLocked(T)).to.be.revertedWithCustomError(f.buyerLock, 'NotReleasable');
      await networkHelpers.time.increaseTo(Number(p.endsAt) + GRACE + 1);
      const before = await f.usdc.balanceOf(f.buyer.address);
      await expect(f.buyerLock.connect(f.stranger).releaseLocked(T)).to.emit(f.buyerLock, 'LockReleased').withArgs(K, f.buyer.address, usd(200));
      expect((await f.usdc.balanceOf(f.buyer.address)) - before).to.equal(usd(200));
      expect((await f.pm.getPolicy(T)).status).to.equal(PStatus.Active);
      await expect(f.buyerLock.releaseLocked(T)).to.be.revertedWithCustomError(f.buyerLock, 'NothingLocked');
      await f.pm.close(T);
      await expectInvariant(f);

      const g = await networkHelpers.loadFixture(fixture);
      await lockedTrade(g);
      await pastClaimWindow(g);
      await g.pm.close(T);
      expect((await g.pm.getPolicy(T)).status).to.equal(PStatus.Closed);
      await expect(g.buyerLock.releaseLocked(T)).to.emit(g.buyerLock, 'LockReleased');
    });

    it('never releases after a claim', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      await claim(f, 100);
      await pastClaimWindow(f);
      await expect(f.buyerLock.releaseLocked(T)).to.be.revertedWithCustomError(f.buyerLock, 'WrongPolicyStatus').withArgs(PStatus.Claimed);
    });

    it('openReview stops releaseLocked; once per trade; only while the lock is claimable; recovery agent only', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      await expect(f.buyerLock.connect(f.stranger).openReview(T, EVIDENCE)).to.be.revertedWithCustomError(f.buyerLock, 'NotRecoveryAgent');
      await expect(f.buyerLock.connect(f.recovery).openReview(T, EVIDENCE)).to.emit(f.buyerLock, 'ReviewOpened');
      await pastClaimWindow(f);
      await expect(f.buyerLock.releaseLocked(T)).to.be.revertedWithCustomError(f.buyerLock, 'WrongState').withArgs(D.Pending);
      await networkHelpers.time.increase(REVIEW);
      await f.buyerLock.finalizeReview(T);
      await expect(f.buyerLock.connect(f.recovery).openReview(T, EVIDENCE)).to.be.revertedWithCustomError(f.buyerLock, 'ReviewAlreadyUsed');
      await expect(f.buyerLock.releaseLocked(T)).to.emit(f.buyerLock, 'LockReleased');

      const g = await networkHelpers.loadFixture(fixture);
      await lockedTrade(g);
      await pastClaimWindow(g);
      await expect(g.buyerLock.connect(g.recovery).openReview(T, EVIDENCE)).to.be.revertedWithCustomError(g.buyerLock, 'ClaimWindowClosed');
      await g.buyerLock.releaseLocked(T);
      await expect(g.buyerLock.connect(g.recovery).openReview(T, EVIDENCE)).to.be.revertedWithCustomError(g.buyerLock, 'NothingLocked');
    });
  });

  describe('a buyer wallet that cannot receive USDC', function () {
    it('never blocks a claim, a repayment or a verdict; the buyer withdraws to another wallet', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await lockedTrade(f);
      await f.usdc.setBlocked(f.buyer.address, true);
      await claim(f, 150);
      await f.pm.connect(f.seller).repay(usd(150));
      await f.buyerLock.confirmReturn(T);
      expect(await f.buyerLock.buyerOwed(f.buyer.address)).to.equal(usd(200));
      await expect(f.buyerLock.connect(f.buyer).withdrawBuyer(f.buyer.address)).to.be.revertedWith('receiver not associated');
      await f.buyerLock.connect(f.buyer).withdrawBuyer(f.stranger.address);
      expect(await f.buyerLock.buyerOwed(f.buyer.address)).to.equal(0);
      await expectInvariant(f);
    });
  });

  describe('settings', function () {
    it('only the owner sets the review period, above 0; only Escrow and PolicyManager call the hooks', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      expect(await f.buyerLock.reviewPeriod()).to.equal(REVIEW);
      await expect(f.buyerLock.setReviewPeriod(0)).to.be.revertedWithCustomError(f.buyerLock, 'InvalidSettings');
      await expect(f.buyerLock.connect(f.stranger).setReviewPeriod(60)).to.be.revertedWithCustomError(f.buyerLock, 'OwnableUnauthorizedAccount');
      await f.buyerLock.setReviewPeriod(600);
      await expect(f.buyerLock.connect(f.stranger).onLockHeld(K, f.buyer.address, 1)).to.be.revertedWithCustomError(f.buyerLock, 'NotEscrow');
      await expect(f.buyerLock.connect(f.stranger).onClaim(K, f.seller.address, 1)).to.be.revertedWithCustomError(f.buyerLock, 'NotPolicyManager');
      await expect(f.buyerLock.connect(f.stranger).onRepaid(K, 1)).to.be.revertedWithCustomError(f.buyerLock, 'NotPolicyManager');
      await expect(f.pm.connect(f.stranger).onForfeit(K, 1)).to.be.revertedWithCustomError(f.pm, 'NotBuyerLock');
    });
  });
});
