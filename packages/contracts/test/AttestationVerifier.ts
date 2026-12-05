import { expect } from 'chai';
import { network } from 'hardhat';
import { TypedDataEncoder, Wallet, ZeroHash, id } from 'ethers';
import { ATTESTATION_TYPES, HOLD_TYPES, PASS_TYPES, attesterName, keyOf } from './helpers.js';

const { ethers, networkHelpers } = await network.create();

const Status = {
  Valid: 0n, BadSignature: 1n, NotPassed: 2n, WrongCheck: 3n, WrongTrade: 4n, Expired: 5n, NotYetValid: 6n,
  BadValidityWindow: 7n, MissingId: 8n, AlreadyUsed: 9n, WrongWallet: 10n, WrongSeller: 11n,
} as const;
const T = 'trade-001';
const K = keyOf(T);

async function deploy() {
  const [owner, consumer, buyer, stranger, seller] = await ethers.getSigners();
  const attester = Wallet.createRandom();
  const verifier = await ethers.deployContract('AttestationVerifier', [attester.address, owner.address]);
  await verifier.setConsumer(consumer.address, true);
  const { chainId } = await ethers.provider.getNetwork();
  const domain = { name: attesterName, version: '1', chainId, verifyingContract: await verifier.getAddress() };
  const t = await networkHelpers.time.latest();
  const signWith = (types: Record<string, { name: string; type: string }[]>, s: Record<string, unknown>, key = attester) =>
    key.signingKey.sign(TypedDataEncoder.hash(domain, types, s)).serialized;

  const pass = (o: Record<string, unknown> = {}) => ({
    tradeId: T, buyerWallet: buyer.address, sellerWallet: seller.address, buyerId: id('buyer'), salary: true, ageVerified: false,
    proofTimestamp: t - 60, attestedAt: t, expiresAt: t + 1800, ...o,
  });
  const payment = (o: Record<string, unknown> = {}) => ({
    tradeId: T, check: 'payment_match', pass: true, buyerId: ZeroHash, utrHash: id('utr-1'), salary: false, ageVerified: false,
    proofTimestamp: 0, attestedAt: t, expiresAt: t + 1800, ...o,
  });
  const hold = (o: Record<string, unknown> = {}) => ({
    tradeId: T, holdRefHash: id('lien-1'), utrHash: id('utr-1'), amountPaise: 4_250_000, holdDate: t - 3600, attestedAt: t, expiresAt: t + 1800, ...o,
  });
  return { verifier, owner, consumer, buyer, stranger, seller, attester, domain, signWith, pass, payment, hold, asC: verifier.connect(consumer) };
}

describe('AttestationVerifier (v2)', function () {
  describe('format', function () {
    it('reads the evidence service types and has the same typehashes and domain', async function () {
      const { verifier, domain } = await networkHelpers.loadFixture(deploy);
      expect(HOLD_TYPES.HoldAttestation.map((f) => f.name)).to.deep.equal(['tradeId', 'holdRefHash', 'utrHash', 'amountPaise', 'holdDate', 'attestedAt', 'expiresAt']);
      expect(await verifier.ATTESTATION_TYPEHASH()).to.equal(id(TypedDataEncoder.from(ATTESTATION_TYPES).encodeType('Attestation')));
      expect(await verifier.PASS_ATTESTATION_TYPEHASH()).to.equal(id(TypedDataEncoder.from(PASS_TYPES).encodeType('PassAttestation')));
      expect(await verifier.HOLD_ATTESTATION_TYPEHASH()).to.equal(id(TypedDataEncoder.from(HOLD_TYPES).encodeType('HoldAttestation')));
      expect(await verifier.domainSeparator()).to.equal(TypedDataEncoder.hashDomain(domain));
    });

    it('computes the digests the evidence service signs', async function () {
      const { verifier, domain, pass, payment, hold } = await networkHelpers.loadFixture(deploy);
      expect(await verifier.hashPassAttestation(pass())).to.equal(TypedDataEncoder.hash(domain, PASS_TYPES, pass()));
      expect(await verifier.hashAttestation(payment())).to.equal(TypedDataEncoder.hash(domain, ATTESTATION_TYPES, payment()));
      expect(await verifier.hashHoldAttestation(hold())).to.equal(TypedDataEncoder.hash(domain, HOLD_TYPES, hold()));
    });
  });

  describe('wallet pass', function () {
    it('accepts a pass for the named wallet and seller once; refuses another wallet, seller or trade', async function () {
      const { verifier, asC, buyer, seller, stranger, signWith, pass } = await networkHelpers.loadFixture(deploy);
      const p = pass();
      const sig = signWith(PASS_TYPES, p);
      expect(PASS_TYPES.PassAttestation.map((f) => f.name).slice(0, 3)).to.deep.equal(['tradeId', 'buyerWallet', 'sellerWallet']);
      expect(await verifier.checkWalletPass(K, stranger.address, seller.address, p, sig)).to.equal(Status.WrongWallet);
      expect(await verifier.checkWalletPass(K, buyer.address, stranger.address, p, sig)).to.equal(Status.WrongSeller, 'issue 2: only the named seller');
      const none = pass({ sellerWallet: ethers.ZeroAddress });
      expect(await verifier.checkWalletPass(K, buyer.address, ethers.ZeroAddress, none, signWith(PASS_TYPES, none))).to.equal(Status.WrongSeller);
      expect(await verifier.checkWalletPass(keyOf('other'), buyer.address, seller.address, p, sig)).to.equal(Status.WrongTrade);
      await expect(asC.verifyWalletPass(K, buyer.address, seller.address, p, sig)).to.emit(verifier, 'AttestationConsumed');
      await expect(asC.verifyWalletPass(K, buyer.address, seller.address, p, sig)).to.be.revertedWithCustomError(verifier, 'AttestationRejected').withArgs(Status.AlreadyUsed);
    });
  });

  describe('payments', function () {
    it('a passed match burns its UTR: one bank payment releases one trade', async function () {
      const { verifier, asC, signWith, payment } = await networkHelpers.loadFixture(deploy);
      const a = payment();
      expect(await asC.verifyPayment.staticCall(K, a, signWith(ATTESTATION_TYPES, a))).to.equal(a.utrHash);
      await asC.verifyPayment(K, a, signWith(ATTESTATION_TYPES, a));
      const b = payment({ tradeId: 'trade-002' });
      await expect(asC.verifyPayment(keyOf('trade-002'), b, signWith(ATTESTATION_TYPES, b))).to.be.revertedWithCustomError(verifier, 'AttestationRejected').withArgs(Status.AlreadyUsed);
    });

    it('a failed match is accepted only by verifyFailedPayment, once, without burning the UTR', async function () {
      const { verifier, asC, signWith, payment } = await networkHelpers.loadFixture(deploy);
      const failed = payment({ pass: false });
      const sig = signWith(ATTESTATION_TYPES, failed);
      expect(await verifier.checkPayment(K, failed, sig, true)).to.equal(Status.NotPassed);
      await asC.verifyFailedPayment(K, failed, sig);
      await expect(asC.verifyFailedPayment(K, failed, sig)).to.be.revertedWithCustomError(verifier, 'AttestationRejected').withArgs(Status.AlreadyUsed);
      const passed = payment();
      await expect(asC.verifyPayment(K, passed, signWith(ATTESTATION_TYPES, passed))).to.not.be.revert(ethers);
    });

    it('refuses another check, no UTR, and a passed statement as a failure', async function () {
      const { verifier, signWith, payment } = await networkHelpers.loadFixture(deploy);
      const wrong = payment({ check: 'upi_sent_sbi' });
      expect(await verifier.checkPayment(K, wrong, signWith(ATTESTATION_TYPES, wrong), true)).to.equal(Status.WrongCheck);
      const noUtr = payment({ utrHash: ZeroHash });
      expect(await verifier.checkPayment(K, noUtr, signWith(ATTESTATION_TYPES, noUtr), true)).to.equal(Status.MissingId);
      const passed = payment();
      expect(await verifier.checkPayment(K, passed, signWith(ATTESTATION_TYPES, passed), false)).to.equal(Status.NotPassed);
    });
  });

  describe('holds', function () {
    it('accepts a HoldAttestation once per hold reference and returns its UTR, amount and date', async function () {
      const { verifier, asC, signWith, hold } = await networkHelpers.loadFixture(deploy);
      const h = hold();
      const sig = signWith(HOLD_TYPES, h);
      const [utrHash, amountPaise, holdDate] = await asC.verifyHold.staticCall(K, h, sig);
      expect([utrHash, amountPaise, holdDate]).to.deep.equal([h.utrHash, 4_250_000n, BigInt(h.holdDate)]);
      await asC.verifyHold(K, h, sig);
      const again = hold({ tradeId: 'trade-002' });
      await expect(asC.verifyHold(keyOf('trade-002'), again, signWith(HOLD_TYPES, again))).to.be.revertedWithCustomError(verifier, 'AttestationRejected').withArgs(Status.AlreadyUsed);
    });

    it('refuses a hold with no reference, no UTR or no amount', async function () {
      const { verifier, signWith, hold } = await networkHelpers.loadFixture(deploy);
      for (const o of [{ holdRefHash: ZeroHash }, { utrHash: ZeroHash }, { amountPaise: 0 }]) {
        const h = hold(o);
        expect(await verifier.checkHold(K, h, signWith(HOLD_TYPES, h))).to.equal(Status.MissingId);
      }
    });
  });

  describe('signatures and time', function () {
    const cases: [string, bigint, (f: Awaited<ReturnType<typeof deploy>>) => [Record<string, unknown>, string]][] = [
      ['signed by another key', Status.BadSignature, (f) => { const h = f.hold(); return [h, f.signWith(HOLD_TYPES, h, Wallet.createRandom())]; }],
      ['changed after signing', Status.BadSignature, (f) => { const h = f.hold(); return [{ ...h, amountPaise: 99_999_999 }, f.signWith(HOLD_TYPES, h)]; }],
      ['for another trade', Status.WrongTrade, (f) => { const h = f.hold({ tradeId: 'x' }); return [h, f.signWith(HOLD_TYPES, h)]; }],
      ['with a window over 30 minutes', Status.BadValidityWindow, (f) => { const b = f.hold(); const h = f.hold({ expiresAt: (b.attestedAt as number) + 1801 }); return [h, f.signWith(HOLD_TYPES, h)]; }],
      ['signed in the future', Status.NotYetValid, (f) => { const b = f.hold(); const h = f.hold({ attestedAt: (b.attestedAt as number) + 3600, expiresAt: (b.attestedAt as number) + 5000 }); return [h, f.signWith(HOLD_TYPES, h)]; }],
    ];
    for (const [name, status, make] of cases) {
      it(`refuses a hold ${name}`, async function () {
        const f = await networkHelpers.loadFixture(deploy);
        const [h, sig] = make(f);
        expect(await f.verifier.checkHold(K, h as never, sig)).to.equal(status);
      });
    }

    it('refuses after 30 minutes and a malleable (high-s) signature', async function () {
      const { verifier, signWith, hold } = await networkHelpers.loadFixture(deploy);
      const h = hold();
      const sig = ethers.Signature.from(signWith(HOLD_TYPES, h));
      const n = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
      const flipped = ethers.concat([sig.r, ethers.toBeHex(n - BigInt(sig.s), 32), ethers.toBeHex(sig.v === 27 ? 28 : 27, 1)]);
      expect(await verifier.checkHold(K, h, flipped)).to.equal(Status.BadSignature);
      await networkHelpers.time.increase(1801);
      expect(await verifier.checkHold(K, h, signWith(HOLD_TYPES, h))).to.equal(Status.Expired);
    });
  });

  describe('access', function () {
    it('lets only consumers consume, and only the owner set consumers and rotate the attester', async function () {
      const { verifier, stranger, owner, buyer, seller, signWith, pass, asC } = await networkHelpers.loadFixture(deploy);
      const p = pass();
      await expect(verifier.connect(stranger).verifyWalletPass(K, buyer.address, seller.address, p, signWith(PASS_TYPES, p))).to.be.revertedWithCustomError(verifier, 'NotConsumer');
      await expect(verifier.connect(stranger).setConsumer(stranger.address, true)).to.be.revertedWithCustomError(verifier, 'OwnableUnauthorizedAccount');
      const next = Wallet.createRandom();
      await verifier.connect(owner).setAttester(next.address);
      await expect(asC.verifyWalletPass(K, buyer.address, seller.address, p, signWith(PASS_TYPES, p))).to.be.revertedWithCustomError(verifier, 'AttestationRejected').withArgs(Status.BadSignature);
      await expect(verifier.connect(owner).setConsumer(ethers.ZeroAddress, true)).to.be.revertedWithCustomError(verifier, 'ZeroAddress');
    });

    it('hands ownership over in two steps', async function () {
      const { verifier, owner, stranger } = await networkHelpers.loadFixture(deploy);
      await verifier.connect(owner).transferOwnership(stranger.address);
      expect(await verifier.owner()).to.equal(owner.address);
      await verifier.connect(stranger).acceptOwnership();
      expect(await verifier.owner()).to.equal(stranger.address);
    });
  });
});
