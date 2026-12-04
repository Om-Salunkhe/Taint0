import { expect } from 'chai';
import { network } from 'hardhat';
import { TypedDataEncoder, id } from 'ethers';
import { COVER, DAY, HOUR, QUOTE_TYPES, TRADE, TRADE_PAISE, deployAll, istDayStart, keyOf, usd } from './helpers.js';

const conn = await network.create();
const { ethers, networkHelpers } = conn;
const fixture = () => deployAll(conn);

const Status = { None: 0n, Created: 1n, Locked: 2n, Active: 3n, Claimed: 4n, Closed: 5n, Cancelled: 6n } as const;
const PickError = {
  None: 0n, NotRegistered: 1n, WrongTrade: 2n, WrongSeller: 3n, AmountsDiffer: 4n, Expired: 5n, TooManyOffers: 6n,
  BadOfferIndex: 7n, CoverMismatch: 8n, BadShare: 9n, FeeOutOfBand: 10n, BadSignature: 11n, DuplicateInsurer: 12n,
} as const;
const VStatus = { WrongTrade: 4n, AlreadyUsed: 9n, NotPassed: 2n, WrongSeller: 11n } as const;

const T = 'trade-001';
const K = keyOf(T);
// Default picks at 100% cover: fees 6.0 / 2.7 / 1.4 USDC, margins 0.5 / 0.6 / 0.1, cover 500 / 300 / 200.
const FEES = { sentinel: usd('6'), vanguard: usd('2.7'), alpha: usd('1.4') };
const MARGINS = { sentinel: usd('0.5'), vanguard: usd('0.6'), alpha: usd('0.1') };
const TOTAL_FEE = usd('10.1');

describe('PolicyManager + Escrow + InsurancePool', function () {
  describe('quote format', function () {
    it('has the typehash and domain the insurer agents sign with, Offer[] included', async function () {
      const { pm, quoteDomain, pick } = await networkHelpers.loadFixture(fixture);
      expect(await pm.QUOTE_TYPEHASH()).to.equal(id(TypedDataEncoder.from(QUOTE_TYPES).encodeType('Quote')));
      expect(await pm.OFFER_TYPEHASH()).to.equal(id(TypedDataEncoder.from(QUOTE_TYPES).encodeType('Offer')));
      expect(await pm.domainSeparator()).to.equal(TypedDataEncoder.hashDomain(quoteDomain));
      const p = await pick(T, 'sentinel', 10_000);
      expect(await pm.hashQuote(p.quote)).to.equal(TypedDataEncoder.hash(quoteDomain, QUOTE_TYPES, p.quote));
    });
  });

  describe('createPolicy', function () {
    it('takes three insurers by share, reserves each pool, holds the fees, binds the buyer from the pass', async function () {
      const { pm, pools, usdc, seller, buyer, create } = await networkHelpers.loadFixture(fixture);
      const before = await usdc.balanceOf(seller.address);
      await expect(create(T)).to.emit(pm, 'PolicyCreated').withArgs(K, T, seller.address, buyer.address, 100, TRADE, TOTAL_FEE, COVER);

      expect(before - (await usdc.balanceOf(seller.address))).to.equal(TOTAL_FEE);
      expect(await usdc.balanceOf(await pm.getAddress())).to.equal(TOTAL_FEE, 'fees are held until release');
      expect(await pools.sentinel.reservedOf(K)).to.equal(usd(500));
      expect(await pools.vanguard.reservedOf(K)).to.equal(usd(300));
      expect(await pools.alpha.reservedOf(K)).to.equal(usd(200));

      const p = await pm.getPolicy(T);
      expect([p.seller, p.buyer, p.status, p.cover, p.tradePaise]).to.deep.equal([seller.address, buyer.address, Status.Created, TRADE, TRADE_PAISE]);
      const shares = await pm.getShares(T);
      expect(shares.map((s) => [s.fee, s.margin])).to.deep.equal([
        [FEES.sentinel, MARGINS.sentinel], [FEES.vanguard, MARGINS.vanguard], [FEES.alpha, MARGINS.alpha],
      ]);
    });

    it('allows 150% cover and reserves 1.5× the trade', async function () {
      const { pm, pools, create, defaultPicks } = await networkHelpers.loadFixture(fixture);
      await create(T, await defaultPicks(T, 2), 150);
      expect((await pm.getPolicy(T)).cover).to.equal(usd(1500));
      expect(await pools.sentinel.reservedOf(K)).to.equal(usd(750));
    });

    describe('refuses picks', function () {
      const cases: [string, bigint, (f: Awaited<ReturnType<typeof fixture>>) => Promise<unknown[]>][] = [
        ['from an unregistered insurer', PickError.NotRegistered, async (f) => {
          const q = await f.quote(T, f.stranger, [{ coverPct: 100, feeBps: 100, shareBps: 10_000, startRateBps: 90 }], { insurer: f.stranger.address });
          return [{ quote: q, signature: await f.sign(q, f.stranger), offerIndex: 0, takeShareBps: 10_000 }];
        }],
        ['for another trade', PickError.WrongTrade, async (f) => [await f.pick(T, 'sentinel', 10_000, 1, { tradeId: 'other' })]],
        ['made out to another seller (no quote squatting)', PickError.WrongSeller, async (f) => [await f.pick(T, 'sentinel', 10_000, 1, { seller: f.stranger.address })]],
        ['whose amounts differ between insurers', PickError.AmountsDiffer, async (f) => [await f.pick(T, 'sentinel', 5_000), await f.pick(T, 'vanguard', 5_000, 1, { tradePaise: 1n })]],
        ['that expired', PickError.Expired, async (f) => [await f.pick(T, 'sentinel', 10_000, 1, { expiresAt: (await f.now()) - 1 })]],
        ['with an offer index past the menu', PickError.BadOfferIndex, async (f) => [await f.pick(T, 'sentinel', 10_000, 3)]],
        ['at another cover level than the policy', PickError.CoverMismatch, async (f) => [await f.pick(T, 'sentinel', 10_000, 0)]],
        ['taking more share than the insurer offered', PickError.BadShare, async (f) => [await f.pick(T, 'sentinel', 3_000), await f.pick(T, 'vanguard', 7_000)]],
        ['with a fee below 0.1%', PickError.FeeOutOfBand, async (f) => {
          const q = await f.quote(T, f.sentinel, [{ coverPct: 100, feeBps: 9, shareBps: 10_000, startRateBps: 9 }]);
          return [{ quote: q, signature: await f.sign(q, f.sentinel), offerIndex: 0, takeShareBps: 10_000 }];
        }],
        ['with a fee above 10%', PickError.FeeOutOfBand, async (f) => {
          const q = await f.quote(T, f.sentinel, [{ coverPct: 100, feeBps: 1_001, shareBps: 10_000, startRateBps: 900 }]);
          return [{ quote: q, signature: await f.sign(q, f.sentinel), offerIndex: 0, takeShareBps: 10_000 }];
        }],
        ['signed by someone else', PickError.BadSignature, async (f) => [await f.pick(T, 'sentinel', 10_000, 1, {}, f.vanguard)]],
        ['from the same insurer twice', PickError.DuplicateInsurer, async (f) => [await f.pick(T, 'sentinel', 5_000), await f.pick(T, 'sentinel', 5_000)]],
      ];
      for (const [name, reason, make] of cases) {
        it(name, async function () {
          const f = await networkHelpers.loadFixture(fixture);
          const picks = await make(f);
          await expect(f.create(T, picks as never)).to.be.revertedWithCustomError(f.pm, 'PickRejected');
          const bad = picks.length - 1;
          await expect(f.create(T, picks as never)).to.be.revertedWithCustomError(f.pm, 'PickRejected').withArgs(bad, reason);
        });
      }
    });

    it('requires shares to add up to 100%', async function () {
      const { pm, create, pick } = await networkHelpers.loadFixture(fixture);
      await expect(create(T, [await pick(T, 'sentinel', 5_000), await pick(T, 'vanguard', 3_000)])).to.be.revertedWithCustomError(pm, 'SharesNotFull').withArgs(8_000);
    });

    it('refuses cover above 150%, a cover duration out of bounds, and a second policy for the same trade', async function () {
      const { pm, create, defaultPicks } = await networkHelpers.loadFixture(fixture);
      await expect(create(T, await defaultPicks(T), 151)).to.be.revertedWithCustomError(pm, 'BadCoverPct');
      await expect(create(T, await defaultPicks(T), 100, 60)).to.be.revertedWithCustomError(pm, 'BadCoverDuration');
      await create(T);
      await expect(create(T)).to.be.revertedWithCustomError(pm, 'PolicyExists');
    });

    it("refuses a pass for another trade", async function () {
      const { pm, verifier, seller, walletPass, defaultPicks } = await networkHelpers.loadFixture(fixture);
      const p = await walletPass('other-trade');
      await expect(pm.connect(seller).createPolicy(T, 100, COVER, await defaultPicks(T), p.statement, p.signature))
        .to.be.revertedWithCustomError(verifier, 'AttestationRejected').withArgs(VStatus.WrongTrade);
    });

    it('refuses a pass used by anyone but the seller the buyer named (issue 2)', async function () {
      const { pm, verifier, stranger, walletPass, pick } = await networkHelpers.loadFixture(fixture);
      const p = await walletPass(T);
      const own = [await pick(T, 'sentinel', 10_000, 1, { seller: stranger.address })];
      await expect(pm.connect(stranger).createPolicy(T, 100, COVER, own, p.statement, p.signature))
        .to.be.revertedWithCustomError(verifier, 'AttestationRejected').withArgs(VStatus.WrongSeller);
      expect((await pm.getPolicy(T)).status).to.equal(Status.None, 'the trade is still free for the real seller');
    });

    it("enforces each pool's limits: per-trade cap and stop line", async function () {      const { pools, create, owner } = await networkHelpers.loadFixture(fixture);
      await pools.sentinel.connect(owner).setLimits(usd(100_000), usd(400), 60);
      await expect(create(T)).to.be.revertedWithCustomError(pools.sentinel, 'AbovePerTradeLimit');
      // 1% of 40,000 = 400 USDC < Sentinel's 500 USDC share of the cover.
      await pools.sentinel.connect(owner).setLimits(usd(100_000), usd(50_000), 1);
      await pools.sentinel.connect(owner).withdraw(usd(60_000), owner.address);
      await expect(create(T)).to.be.revertedWithCustomError(pools.sentinel, 'AboveStopLine');
    });
  });

  describe('lock (review fix: must match the policy)', function () {
    it('refuses another amount, another buyer, a non-seller, and a bad deadline', async function () {
      const { pm, escrow, seller, stranger, create, lock, now } = await networkHelpers.loadFixture(fixture);
      await create(T);
      await expect(lock(T, usd(10))).to.be.revertedWithCustomError(pm, 'LockMismatch');
      await expect(lock(T, TRADE, stranger.address)).to.be.revertedWithCustomError(pm, 'LockMismatch');
      await expect(escrow.connect(stranger).lock(T, (await pm.getPolicy(T)).buyer, TRADE, (await now()) + HOUR)).to.be.revertedWithCustomError(pm, 'NotSeller');
      await expect(escrow.connect(seller).lock(T, (await pm.getPolicy(T)).buyer, TRADE, (await now()) + 3 * HOUR)).to.be.revertedWithCustomError(escrow, 'BadDeadline');
      await expect(lock(T)).to.emit(escrow, 'Locked');
      expect((await pm.getPolicy(T)).status).to.equal(Status.Locked);
    });

    it('refuses a trade with no policy', async function () {
      const { pm, lock } = await networkHelpers.loadFixture(fixture);
      await expect(lock(T)).to.be.revertedWithCustomError(pm, 'WrongStatus').withArgs(Status.None);
    });

    it('closes the lock window; anyone may then cancel and the seller gets the fees back (review fix)', async function () {
      const { pm, pools, usdc, seller, stranger, create, lock } = await networkHelpers.loadFixture(fixture);
      await create(T);
      await expect(pm.connect(stranger).cancel(T)).to.be.revertedWithCustomError(pm, 'LockWindowOpen');
      await networkHelpers.time.increase(31 * 60);
      await expect(lock(T)).to.be.revertedWithCustomError(pm, 'LockWindowClosed');
      const before = await usdc.balanceOf(seller.address);
      await expect(pm.connect(stranger).cancel(T)).to.emit(pm, 'PolicyCancelled').withArgs(K, TOTAL_FEE);
      expect((await usdc.balanceOf(seller.address)) - before).to.equal(TOTAL_FEE);
      expect(await pools.sentinel.reserved()).to.equal(0n);
    });
  });

  describe('release', function () {
    it('sends the USDC to the buyer, starts the cover, credits margins to insurers and pays the rest to their pools', async function () {
      const { pm, escrow, pools, usdc, buyer, sentinel, vanguard, alpha, create, lock, release } = await networkHelpers.loadFixture(fixture);
      await create(T);
      await lock(T);
      await expect(release(T)).to.emit(escrow, 'Released');
      expect(await usdc.balanceOf(buyer.address)).to.equal(TRADE);
      expect(await pm.marginOwed(sentinel.address)).to.equal(MARGINS.sentinel);
      expect(await pm.marginOwed(vanguard.address)).to.equal(MARGINS.vanguard);
      expect(await pm.marginOwed(alpha.address)).to.equal(MARGINS.alpha);
      expect(await usdc.balanceOf(sentinel.address)).to.equal(0n, 'issue 3: release sends nothing to insurer wallets');
      expect((await pools.sentinel.getPoolMetrics())[0]).to.equal(usd(100_000) + FEES.sentinel - MARGINS.sentinel);
      expect(await usdc.balanceOf(await pm.getAddress())).to.equal(MARGINS.sentinel + MARGINS.vanguard + MARGINS.alpha);
      const p = await pm.getPolicy(T);
      expect(p.status).to.equal(Status.Active);
      expect(p.endsAt - p.startedAt).to.equal(BigInt(COVER), 'cover period starts at release (review fix)');
      expect(p.utrHash).to.equal(id(`utr-${T}`));
    });

    it('insurers withdraw their margins themselves, to their own wallet or another (issue 3)', async function () {
      const { pm, usdc, sentinel, vanguard, stranger, active } = await networkHelpers.loadFixture(fixture);
      await active(T);
      await expect(pm.connect(sentinel).withdrawMargin(ethers.ZeroAddress)).to.be.revertedWithCustomError(pm, 'ZeroAddress');
      await expect(pm.connect(sentinel).withdrawMargin(sentinel.address)).to.emit(pm, 'MarginWithdrawn').withArgs(sentinel.address, sentinel.address, MARGINS.sentinel);
      expect(await usdc.balanceOf(sentinel.address)).to.equal(MARGINS.sentinel);
      expect(await pm.marginOwed(sentinel.address)).to.equal(0n);
      await expect(pm.connect(sentinel).withdrawMargin(sentinel.address)).to.be.revertedWithCustomError(pm, 'ZeroAmount');
      await pm.connect(vanguard).withdrawMargin(stranger.address);
      expect(await usdc.balanceOf(stranger.address)).to.equal(MARGINS.vanguard);
      await expect(pm.connect(stranger).withdrawMargin(stranger.address)).to.be.revertedWithCustomError(pm, 'ZeroAmount');
    });

    it('lets only the buyer or seller release, and uses each UTR once', async function () {      const { escrow, verifier, stranger, create, lock, release, payment } = await networkHelpers.loadFixture(fixture);
      await create(T);
      await lock(T);
      const pay = await payment(T);
      await expect(escrow.connect(stranger).release(T, pay.statement, pay.signature)).to.be.revertedWithCustomError(escrow, 'NotParty');
      await release(T, 'same-utr');
      await create('trade-002');
      await lock('trade-002');
      await expect(release('trade-002', 'same-utr')).to.be.revertedWithCustomError(verifier, 'AttestationRejected').withArgs(VStatus.AlreadyUsed);
    });

    it('lets the buyer mark payment started once, for 15 more minutes', async function () {
      const { escrow, buyer, seller, create, lock } = await networkHelpers.loadFixture(fixture);
      await create(T);
      await lock(T);
      const d0 = (await escrow.getTrade(T)).deadline;
      await expect(escrow.connect(seller).markPaymentStarted(T)).to.be.revertedWithCustomError(escrow, 'NotBuyer');
      await escrow.connect(buyer).markPaymentStarted(T);
      expect((await escrow.getTrade(T)).deadline - d0).to.equal(15n * 60n);
      await expect(escrow.connect(buyer).markPaymentStarted(T)).to.be.revertedWithCustomError(escrow, 'AlreadyStarted');
    });
  });

  describe('refundOnMismatch and expire', function () {
    it('a failed payment_match returns the USDC and the fees to the seller and frees the cover', async function () {
      const { pm, escrow, verifier, pools, usdc, seller, buyer, create, lock, payment } = await networkHelpers.loadFixture(fixture);
      await create(T);
      await lock(T);
      const passed = await payment(T);
      await expect(escrow.connect(buyer).refundOnMismatch(T, passed.statement, passed.signature))
        .to.be.revertedWithCustomError(verifier, 'AttestationRejected').withArgs(VStatus.NotPassed);
      const failed = await payment(T, 'utr-x', false);
      const before = await usdc.balanceOf(seller.address);
      await expect(escrow.connect(buyer).refundOnMismatch(T, failed.statement, failed.signature)).to.emit(escrow, 'RefundedOnMismatch');
      expect((await usdc.balanceOf(seller.address)) - before).to.equal(TRADE + TOTAL_FEE);
      expect((await pm.getPolicy(T)).status).to.equal(Status.Cancelled);
      expect(await pools.vanguard.reserved()).to.equal(0n);
    });

    it('only the buyer may refund early: the seller cannot use a stale failed match (issue 1)', async function () {
      const { pm, escrow, seller, buyer, create, lock, payment, release } = await networkHelpers.loadFixture(fixture);
      await create(T);
      await lock(T);
      const stale = await payment(T, 'utr-wrong', false);
      // The buyer pays again correctly; before anyone releases, the seller tries the older failed match.
      await expect(escrow.connect(seller).refundOnMismatch(T, stale.statement, stale.signature)).to.be.revertedWithCustomError(escrow, 'NotBuyer');
      await expect(release(T)).to.emit(escrow, 'Released');
      expect((await pm.getPolicy(T)).status).to.equal(Status.Active);
      await expect(escrow.connect(buyer).refundOnMismatch(T, stale.statement, stale.signature)).to.be.revertedWithCustomError(escrow, 'WrongStatus');
    });

    it('a failed match does not burn the UTR: a later correct match with it still releases another trade', async function () {      const { escrow, buyer, create, lock, payment, release } = await networkHelpers.loadFixture(fixture);
      await create(T);
      await lock(T);
      const failed = await payment(T, 'utr-shared', false);
      await escrow.connect(buyer).refundOnMismatch(T, failed.statement, failed.signature);
      await create('trade-002');
      await lock('trade-002');
      await expect(release('trade-002', 'utr-shared')).to.emit(escrow, 'Released');
    });

    it('expire refunds after the deadline, not before', async function () {
      const { pm, escrow, usdc, seller, stranger, create, lock } = await networkHelpers.loadFixture(fixture);
      await create(T);
      await lock(T);
      await expect(escrow.connect(stranger).expire(T)).to.be.revertedWithCustomError(escrow, 'DeadlineNotPassed');
      await networkHelpers.time.increase(HOUR + 1);
      const before = await usdc.balanceOf(seller.address);
      await expect(escrow.connect(stranger).expire(T)).to.emit(escrow, 'Expired');
      expect((await usdc.balanceOf(seller.address)) - before).to.equal(TRADE + TOTAL_FEE);
      expect((await pm.getPolicy(T)).status).to.equal(Status.Cancelled);
    });
  });

  describe('claim', function () {
    it('a hold below the cover pays only the amount held, split by share, and records the debt', async function () {
      const { pm, pools, usdc, seller, active, hold } = await networkHelpers.loadFixture(fixture);
      await active(T);
      const h = await hold(T, { amountPaise: 4_250_000n }); // ₹42,500 = 500 USDC at the trade's rate
      const before = await usdc.balanceOf(seller.address);
      await expect(pm.connect(seller).claim(T, h.statement, h.signature)).to.emit(pm, 'Claimed').withArgs(K, seller.address, usd(500), usd(500), h.statement.holdDate);
      expect((await usdc.balanceOf(seller.address)) - before).to.equal(usd(500));
      expect(await pm.debtOf(seller.address)).to.equal(usd(500));
      expect(await pm.poolDebt(seller.address, await pools.sentinel.getAddress())).to.equal(usd(250));
      expect(await pools.vanguard.receivable()).to.equal(usd(150));
      expect(await pools.alpha.reserved()).to.equal(0n, 'the rest of the reservation is freed');
      expect((await pm.getPolicy(T)).status).to.equal(Status.Claimed);
    });

    it('a hold above the cover pays the cover; 150% cover pays up to 1.5× the trade', async function () {
      const { pm, usdc, seller, active, hold, defaultPicks } = await networkHelpers.loadFixture(fixture);
      await active(T, await defaultPicks(T, 2), 150);
      const h = await hold(T, { amountPaise: 30_000_000n }); // ₹3,00,000 held, more than the cover
      const before = await usdc.balanceOf(seller.address);
      await pm.connect(seller).claim(T, h.statement, h.signature);
      expect((await usdc.balanceOf(seller.address)) - before).to.equal(usd(1500));
    });

    it('accepts a hold dated the same IST day as the release (review fix)', async function () {
      const { pm, seller, active, hold } = await networkHelpers.loadFixture(fixture);
      await active(T);
      const started = Number((await pm.getPolicy(T)).startedAt);
      const h = await hold(T, { holdDate: istDayStart(started) });
      expect(istDayStart(started)).to.be.lessThanOrEqual(started);
      await expect(pm.connect(seller).claim(T, h.statement, h.signature)).to.emit(pm, 'Claimed');
    });

    it('refuses a hold dated before the cover started or after it ended', async function () {
      const { pm, seller, active, hold } = await networkHelpers.loadFixture(fixture);
      await active(T);
      const p = await pm.getPolicy(T);
      const early = await hold(T, { holdDate: istDayStart(Number(p.startedAt)) - 1 });
      await expect(pm.connect(seller).claim(T, early.statement, early.signature)).to.be.revertedWithCustomError(pm, 'HoldOutsidePeriod');
      const late = await hold(T, { holdDate: Number(p.endsAt) + 1, ref: 'other' });
      await expect(pm.connect(seller).claim(T, late.statement, late.signature)).to.be.revertedWithCustomError(pm, 'HoldOutsidePeriod');
    });

    it('refuses a hold naming another UTR, and a reused hold reference', async function () {
      const { pm, verifier, seller, active, hold } = await networkHelpers.loadFixture(fixture);
      await active(T);
      const wrongUtr = await hold(T, { utr: 'someone-else' });
      await expect(pm.connect(seller).claim(T, wrongUtr.statement, wrongUtr.signature)).to.be.revertedWithCustomError(pm, 'HoldUtrMismatch');

      await active('trade-002');
      const h1 = await hold(T, { ref: 'lien-9' });
      await pm.connect(seller).claim(T, h1.statement, h1.signature);
      const h2 = await hold('trade-002', { ref: 'lien-9' });
      await expect(pm.connect(seller).claim('trade-002', h2.statement, h2.signature))
        .to.be.revertedWithCustomError(verifier, 'AttestationRejected').withArgs(VStatus.AlreadyUsed);
    });

    it('lets the seller or the recovery agent claim, nobody else, and not after the claim grace', async function () {
      const { pm, recovery, stranger, active, hold } = await networkHelpers.loadFixture(fixture);
      await active(T);
      await active('trade-002'); // opened before the claim: a seller in debt can't open new policies
      const h = await hold(T);
      await expect(pm.connect(stranger).claim(T, h.statement, h.signature)).to.be.revertedWithCustomError(pm, 'NotClaimant');
      await expect(pm.connect(recovery).claim(T, h.statement, h.signature)).to.emit(pm, 'Claimed');

      await networkHelpers.time.increase(COVER + 3 * DAY + 1);
      const late = await hold('trade-002');
      await expect(pm.connect(recovery).claim('trade-002', late.statement, late.signature)).to.be.revertedWithCustomError(pm, 'ClaimWindowClosed');
    });
  });

  describe('repay and write-off', function () {
    async function claimed(f: Awaited<ReturnType<typeof fixture>>) {
      await f.active(T);
      const h = await f.hold(T, { amountPaise: 4_250_000n });
      await f.pm.connect(f.seller).claim(T, h.statement, h.signature);
    }

    it('repay pays the pools back pro rata; a seller in debt cannot insure a new trade until repaid', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await claimed(f);
      await expect(f.create('trade-002')).to.be.revertedWithCustomError(f.pm, 'SellerHasDebt');
      await expect(f.pm.connect(f.seller).repay(usd(501))).to.be.revertedWithCustomError(f.pm, 'BadRepayAmount');

      await f.pm.connect(f.seller).repay(usd(100));
      expect(await f.pools.sentinel.receivable()).to.equal(usd(200));
      expect(await f.pools.vanguard.receivable()).to.equal(usd(120));
      expect(await f.pools.alpha.receivable()).to.equal(usd(80));
      await expect(f.pm.connect(f.seller).repay(usd(400))).to.emit(f.pm, 'Repaid').withArgs(f.seller.address, usd(400), 0n);
      expect(await f.pools.sentinel.receivable()).to.equal(0n);
      expect((await f.pools.sentinel.getPoolMetrics())[0]).to.equal(usd(100_000) + FEES.sentinel - MARGINS.sentinel);
      await expect(f.create('trade-002')).to.emit(f.pm, 'PolicyCreated');
    });

    it('repay rounds without losing dust: uneven amounts still clear the debt exactly', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await claimed(f);
      for (const a of ['33.333333', '0.000001', '166.666666', '300']) await f.pm.connect(f.seller).repay(usd(a));
      expect(await f.pm.debtOf(f.seller.address)).to.equal(0n);
      for (const p of Object.values(f.pools)) expect(await p.receivable()).to.equal(0n);
    });

    it('write-off: the recovery agent proposes, the owner confirms, the pools keep the loss', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await claimed(f);
      const evidence = id('evidence-pack');
      await expect(f.pm.connect(f.stranger).writeOff(T, evidence)).to.be.revertedWithCustomError(f.pm, 'NotRecoveryAgent');
      await expect(f.pm.connect(f.owner).confirmWriteOff(T)).to.be.revertedWithCustomError(f.pm, 'NoProposal');
      await f.pm.connect(f.recovery).writeOff(T, evidence);
      await expect(f.pm.connect(f.recovery).confirmWriteOff(T)).to.be.revertedWithCustomError(f.pm, 'OwnableUnauthorizedAccount');
      await expect(f.pm.connect(f.owner).confirmWriteOff(T)).to.emit(f.pm, 'WrittenOff').withArgs(K, f.seller.address, usd(500), evidence, f.owner.address);
      expect(await f.pm.debtOf(f.seller.address)).to.equal(0n);
      expect(await f.pools.sentinel.receivable()).to.equal(0n);
      expect((await f.pools.sentinel.getPoolMetrics())[0]).to.equal(usd(100_000) + FEES.sentinel - MARGINS.sentinel - usd(250));
      await expect(f.pm.connect(f.owner).confirmWriteOff(T)).to.be.revertedWithCustomError(f.pm, 'NoProposal');
    });
    it('a write-off clears only its own policy: two claims, a partial repay, one write-off (issue 5)', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await f.active(T);
      await f.active('trade-002');
      for (const t of [T, 'trade-002']) {
        const h = await f.hold(t, { amountPaise: 4_250_000n });
        await f.pm.connect(f.seller).claim(t, h.statement, h.signature);
      }
      expect(await f.pm.debtOf(f.seller.address)).to.equal(usd(1000));
      // Repays go oldest first: 300 of trade-001's 500.
      await expect(f.pm.connect(f.seller).repay(usd(300))).to.emit(f.pm, 'PolicyRepaid').withArgs(K, usd(300), usd(200));
      expect(await f.pm.policyDebt(K)).to.equal(usd(200));
      expect(await f.pm.policyDebt(keyOf('trade-002'))).to.equal(usd(500));

      await f.pm.connect(f.recovery).writeOff(T, id('evidence'));
      await expect(f.pm.connect(f.owner).confirmWriteOff(T)).to.emit(f.pm, 'WrittenOff').withArgs(K, f.seller.address, usd(200), id('evidence'), f.owner.address);
      expect(await f.pm.debtOf(f.seller.address)).to.equal(usd(500), "trade-002's debt stays");
      expect(await f.pm.policyDebt(keyOf('trade-002'))).to.equal(usd(500));
      expect(await f.pm.poolDebt(f.seller.address, await f.pools.sentinel.getAddress())).to.equal(usd(250));

      await f.pm.connect(f.seller).repay(usd(500));
      expect(await f.pm.debtOf(f.seller.address)).to.equal(0n);
      for (const p of Object.values(f.pools)) expect(await p.receivable()).to.equal(0n);
    });

    it('refuses a write-off for a policy that owes nothing', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await claimed(f);
      await f.pm.connect(f.seller).repay(usd(500));
      await expect(f.pm.connect(f.recovery).writeOff(T, id('evidence'))).to.be.revertedWithCustomError(f.pm, 'NothingOwed');
    });
  });

  describe('close', function () {    it('anyone may close after the cover period plus the claim grace, freeing the cover', async function () {
      const { pm, pools, stranger, active } = await networkHelpers.loadFixture(fixture);
      await active(T);
      await networkHelpers.time.increase(COVER + 1);
      await expect(pm.connect(stranger).close(T)).to.be.revertedWithCustomError(pm, 'CoverStillRunning');
      await networkHelpers.time.increase(3 * DAY);
      await expect(pm.connect(stranger).close(T)).to.emit(pm, 'PolicyClosed');
      expect(await pools.sentinel.reserved()).to.equal(0n);
      expect((await pm.getPolicy(T)).status).to.equal(Status.Closed);
    });
  });

  describe('admin', function () {
    it('registers an insurer only with its own pool on the same USDC', async function () {
      const { pm, pools, stranger, owner } = await networkHelpers.loadFixture(fixture);
      await expect(pm.connect(owner).registerInsurer(stranger.address, await pools.sentinel.getAddress(), 10)).to.be.revertedWithCustomError(pm, 'PoolMismatch');
      await expect(pm.connect(stranger).registerInsurer(stranger.address, await pools.sentinel.getAddress(), 10)).to.be.revertedWithCustomError(pm, 'OwnableUnauthorizedAccount');
    });

    it("refuses to swap an insurer's pool while it carries cover or is owed repayments (issue 4)", async function () {
      const f = await networkHelpers.loadFixture(fixture);
      const fresh = await ethers.deployContract('InsurancePool', [await f.usdc.getAddress(), f.sentinel.address, f.owner.address, usd(1000), usd(1000), 60]);
      const oldPool = await f.pools.sentinel.getAddress();
      await f.create(T);
      await expect(f.pm.connect(f.owner).registerInsurer(f.sentinel.address, await fresh.getAddress(), 10)).to.be.revertedWithCustomError(f.pm, 'PoolInUse').withArgs(oldPool);
      await f.lock(T);
      await f.release(T);
      const h = await f.hold(T, { amountPaise: 4_250_000n });
      await f.pm.connect(f.seller).claim(T, h.statement, h.signature);
      expect(await f.pools.sentinel.reserved()).to.equal(0n);
      await expect(f.pm.connect(f.owner).registerInsurer(f.sentinel.address, await fresh.getAddress(), 10)).to.be.revertedWithCustomError(f.pm, 'PoolInUse').withArgs(oldPool);
      await f.pm.connect(f.seller).repay(usd(500));
      await expect(f.pm.connect(f.owner).registerInsurer(f.sentinel.address, await fresh.getAddress(), 10)).to.emit(f.pm, 'InsurerRegistered');
      // Re-registering the same pool is always allowed (for example, to change the margin).
      await expect(f.pm.connect(f.owner).registerInsurer(f.vanguard.address, await f.pools.vanguard.getAddress(), 25)).to.emit(f.pm, 'InsurerRegistered');
    });

    it('repay places every unit: after a full repay nothing but unclaimed margins stays in PolicyManager (issue 4)', async function () {
      const f = await networkHelpers.loadFixture(fixture);
      await f.active(T);
      const h = await f.hold(T, { amountPaise: 4_250_000n });
      await f.pm.connect(f.seller).claim(T, h.statement, h.signature);
      for (const a of ['0.000001', '123.456789', '376.54321']) await f.pm.connect(f.seller).repay(usd(a));
      expect(await f.pm.debtOf(f.seller.address)).to.equal(0n);
      for (const p of Object.values(f.pools)) expect(await p.receivable()).to.equal(0n);
      expect(await f.usdc.balanceOf(await f.pm.getAddress())).to.equal(MARGINS.sentinel + MARGINS.vanguard + MARGINS.alpha);
    });

    it('a deactivated insurer cannot be picked; open policies carry on', async function () {      const { pm, owner, sentinel, create, pick } = await networkHelpers.loadFixture(fixture);
      await create(T);
      await pm.connect(owner).setInsurerActive(sentinel.address, false);
      await expect(create('trade-002', [await pick('trade-002', 'sentinel', 10_000)])).to.be.revertedWithCustomError(pm, 'PickRejected').withArgs(0, PickError.NotRegistered);
      expect((await pm.getPolicy(T)).status).to.equal(Status.Created);
    });

    it('only the escrow may call the escrow hooks', async function () {
      const { pm, stranger } = await networkHelpers.loadFixture(fixture);
      await expect(pm.connect(stranger).onLocked(K, stranger.address, stranger.address, 1)).to.be.revertedWithCustomError(pm, 'NotEscrow');
      await expect(pm.connect(stranger).onReleased(K, K)).to.be.revertedWithCustomError(pm, 'NotEscrow');
      await expect(pm.connect(stranger).onCancelled(K)).to.be.revertedWithCustomError(pm, 'NotEscrow');
    });

    it('checkPick tells the seller agent why a pick would fail, without sending', async function () {
      const { pm, seller, pick } = await networkHelpers.loadFixture(fixture);
      const good = await pick(T, 'sentinel', 10_000);
      expect(await pm.checkPick(seller.address, 100, good)).to.equal(PickError.None);
      expect(await pm.checkPick(seller.address, 150, good)).to.equal(PickError.CoverMismatch);
    });
  });
});
