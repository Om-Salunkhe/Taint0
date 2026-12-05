// Shared fixture for the v2 tests: AttestationVerifier, three InsurancePools (Sentinel, Vanguard, Alpha), PolicyManager
// and Escrow on a mock USDC, with a mock HTS system contract at 0x167. Statements are signed exactly like
// apps/evidence/src/attester.ts; quotes exactly like an insurer agent (EIP-712 "TaintZero Quote", nested Offer[]).
import { readFileSync } from 'node:fs';
import { TypedDataEncoder, Wallet, ZeroHash, id, keccak256, parseUnits, toUtf8Bytes } from 'ethers';
import type { network } from 'hardhat';

type Conn = Awaited<ReturnType<typeof network.create>>;
type Field = { name: string; type: string };

// The evidence service's own type definitions, so a drift between the apps fails these tests.
const attesterSrc = readFileSync(new URL('../../../apps/evidence/src/attester.ts', import.meta.url), 'utf8');
const typeBlock = (name: string): Field[] => {
  const block = attesterSrc.match(new RegExp(`export const ${name} = \\{[\\s\\S]*?\\n\\};`))?.[0] ?? '';
  return [...block.matchAll(/\{ name: '(\w+)', type: '(\w+)' \}/g)].map(([, n, t]) => ({ name: n!, type: t! }));
};
export const ATTESTATION_TYPES = { Attestation: typeBlock('TYPES') };
export const PASS_TYPES = { PassAttestation: typeBlock('PASS_TYPES') };
export const HOLD_TYPES = { HoldAttestation: typeBlock('HOLD_TYPES') };
export const attesterName = attesterSrc.match(/name: '([^']+)'/)?.[1] ?? '';

/** The quote type insurer agents sign. Must match PolicyManager.QUOTE_TYPEHASH. */
export const QUOTE_TYPES = {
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

export const HTS_ADDRESS = '0x0000000000000000000000000000000000000167';
export const usd = (n: number | string) => parseUnits(String(n), 6);
export const keyOf = (tradeId: string) => keccak256(toUtf8Bytes(tradeId));
export const HOUR = 3600;
export const DAY = 24 * HOUR;
export const COVER = 7 * DAY;
/** 1000 USDC = ₹85,000 (8,500,000 paise) in every default quote. */
export const TRADE = usd(1000);
export const TRADE_PAISE = 8_500_000n;
export const istDayStart = (t: number) => Math.floor((t + 19_800) / DAY) * DAY - 19_800;

export type Offer = { coverPct: number; feeBps: number; shareBps: number; startRateBps: number; lockBps: number };
/** An offer as tests write it: `lockBps` defaults to 0 (no buyer lock), as in v2. */
export type OfferInput = Omit<Offer, 'lockBps'> & { lockBps?: number };
export type Quote = {
  tradeId: string;
  insurer: string;
  seller: string;
  tradeMicroUsdc: bigint;
  tradePaise: bigint;
  expiresAt: number;
  offers: Offer[];
};
export type Pick = { quote: Quote; signature: string; offerIndex: number; takeShareBps: number };

/** Each insurer's default menu: cover 80 / 100 / 150 %, with these fees (bps of the trade). */
export const MENUS = {
  sentinel: [80, 100, 150].map((c, i) => ({ coverPct: c, feeBps: [100, 120, 170][i]!, shareBps: 10_000, startRateBps: [95, 115, 165][i]! })),
  vanguard: [80, 100, 150].map((c, i) => ({ coverPct: c, feeBps: [75, 90, 130][i]!, shareBps: 6_000, startRateBps: [70, 85, 125][i]! })),
  alpha: [80, 100, 150].map((c, i) => ({ coverPct: c, feeBps: [60, 70, 110][i]!, shareBps: 4_000, startRateBps: [55, 65, 105][i]! })),
};

export async function deployAll({ ethers, networkHelpers }: Conn) {
  const [owner, seller, buyer, sentinel, vanguard, alpha, recovery, stranger] = await ethers.getSigners();

  const hts = await ethers.deployContract('MockHTS');
  await networkHelpers.setCode(HTS_ADDRESS, await ethers.provider.getCode(await hts.getAddress()));

  const usdc = await ethers.deployContract('MockUSDC');
  const usdcAddr = await usdc.getAddress();
  const attester = Wallet.createRandom();
  const verifier = await ethers.deployContract('AttestationVerifier', [attester.address, owner.address]);
  const verifierAddr = await verifier.getAddress();

  const pool = async (insurer: string, stopLinePct: number) =>
    ethers.deployContract('InsurancePool', [usdcAddr, insurer, owner.address, usd(100_000), usd(50_000), stopLinePct]);
  const pools = {
    sentinel: await pool(sentinel.address, 60),
    vanguard: await pool(vanguard.address, 75),
    alpha: await pool(alpha.address, 85),
  };
  const pm = await ethers.deployContract('PolicyManager', [usdcAddr, verifierAddr, owner.address]);
  const pmAddr = await pm.getAddress();
  const escrow = await ethers.deployContract('Escrow', [usdcAddr, verifierAddr, pmAddr, owner.address, 2 * HOUR]);
  const escrowAddr = await escrow.getAddress();
  const buyerLock = await ethers.deployContract('BuyerLock', [usdcAddr, pmAddr, owner.address, 14 * DAY]);
  const buyerLockAddr = await buyerLock.getAddress();

  await verifier.setConsumer(pmAddr, true);
  await verifier.setConsumer(escrowAddr, true);
  await pm.setEscrow(escrowAddr);
  await pm.setRecoveryAgent(recovery.address);
  await pm.setBuyerLock(buyerLockAddr);
  const margins = { sentinel: 10, vanguard: 20, alpha: 5 };
  const insurers = { sentinel, vanguard, alpha };
  for (const name of ['sentinel', 'vanguard', 'alpha'] as const) {
    await pools[name].setPolicyManager(pmAddr);
    await pm.registerInsurer(insurers[name].address, await pools[name].getAddress(), margins[name]);
  }

  // Capital: 100,000 USDC per pool. The seller holds 50,000 and approves both contracts.
  await usdc.mint(owner.address, usd(300_000));
  for (const p of Object.values(pools)) {
    await usdc.approve(await p.getAddress(), ethers.MaxUint256);
    await p.deposit(usd(100_000));
  }
  await usdc.mint(seller.address, usd(50_000));
  await usdc.connect(seller).approve(pmAddr, ethers.MaxUint256);
  await usdc.connect(seller).approve(escrowAddr, ethers.MaxUint256);

  const { chainId } = await ethers.provider.getNetwork();
  const attesterDomain = { name: attesterName, version: '1', chainId, verifyingContract: verifierAddr };
  const quoteDomain = { name: 'TaintZero Quote', version: '1', chainId, verifyingContract: pmAddr };
  const now = () => networkHelpers.time.latest();

  // ---- evidence-service statements ----

  async function walletPass(tradeId: string, buyerWallet = buyer.address, over: Record<string, unknown> = {}) {
    const t = await now();
    const statement = {
      tradeId, buyerWallet, sellerWallet: seller.address, buyerId: id('buyer-1'), salary: true, ageVerified: true,
      proofTimestamp: t - 60, attestedAt: t, expiresAt: t + 1800, ...over,
    };
    return { statement, signature: attester.signingKey.sign(TypedDataEncoder.hash(attesterDomain, PASS_TYPES, statement)).serialized };
  }

  async function payment(tradeId: string, utr = `utr-${tradeId}`, pass = true, over: Record<string, unknown> = {}) {
    const t = await now();
    const statement = {
      tradeId, check: 'payment_match', pass, buyerId: ZeroHash, utrHash: id(utr), salary: false, ageVerified: false,
      proofTimestamp: 0, attestedAt: t, expiresAt: t + 1800, ...over,
    };
    return { statement, signature: attester.signingKey.sign(TypedDataEncoder.hash(attesterDomain, ATTESTATION_TYPES, statement)).serialized };
  }

  async function hold(tradeId: string, o: { utr?: string; ref?: string; amountPaise?: bigint; holdDate?: number } = {}) {
    const t = await now();
    const statement = {
      tradeId,
      holdRefHash: id(o.ref ?? `lien-${tradeId}`),
      utrHash: id(o.utr ?? `utr-${tradeId}`),
      amountPaise: o.amountPaise ?? TRADE_PAISE,
      holdDate: o.holdDate ?? istDayStart(t),
      attestedAt: t,
      expiresAt: t + 1800,
    };
    return { statement, signature: attester.signingKey.sign(TypedDataEncoder.hash(attesterDomain, HOLD_TYPES, statement)).serialized };
  }

  // ---- insurer quotes ----

  async function quote(tradeId: string, insurer: typeof sentinel, offers: OfferInput[], over: Partial<Omit<Quote, 'offers'>> & { offers?: OfferInput[] } = {}): Promise<Quote> {
    return {
      tradeId, insurer: insurer.address, seller: seller.address, tradeMicroUsdc: TRADE, tradePaise: TRADE_PAISE,
      expiresAt: (await now()) + 600, ...over, offers: (over.offers ?? offers).map((o) => ({ lockBps: 0, ...o })),
    };
  }
  const sign = (q: Quote, signer: typeof sentinel) => signer.signTypedData(quoteDomain, QUOTE_TYPES, q);
  async function pick(tradeId: string, who: 'sentinel' | 'vanguard' | 'alpha', share: number, offerIndex = 1, over: Partial<Quote> = {}, signer?: typeof sentinel, lockBps = 0): Promise<Pick> {
    const q = await quote(tradeId, insurers[who], MENUS[who].map((o) => ({ ...o, lockBps })), over);
    return { quote: q, signature: await sign(q, signer ?? insurers[who]), offerIndex, takeShareBps: share };
  }
  /** Sentinel 50%, Vanguard 30%, Alpha 20%, all at the offer index given (1 = 100% cover). */
  const defaultPicks = async (tradeId: string, offerIndex = 1) =>
    [await pick(tradeId, 'sentinel', 5_000, offerIndex), await pick(tradeId, 'vanguard', 3_000, offerIndex), await pick(tradeId, 'alpha', 2_000, offerIndex)];

  // ---- flow steps ----

  async function create(tradeId: string, picks?: Pick[], coverPct = 100, coverDuration = COVER) {
    const p = await walletPass(tradeId);
    return pm.connect(seller).createPolicy(tradeId, coverPct, coverDuration, picks ?? (await defaultPicks(tradeId)), p.statement, p.signature);
  }
  async function lock(tradeId: string, amount = TRADE, to = buyer.address) {
    return escrow.connect(seller).lock(tradeId, to, amount, (await now()) + HOUR);
  }
  async function release(tradeId: string, utr?: string) {
    const pay = await payment(tradeId, utr);
    return escrow.connect(buyer).release(tradeId, pay.statement, pay.signature);
  }
  /** createPolicy → lock → release with the default picks at 100% cover. */
  async function active(tradeId: string, picks?: Pick[], coverPct = 100) {
    await create(tradeId, picks, coverPct);
    await lock(tradeId);
    await release(tradeId);
  }

  return {
    owner, seller, buyer, sentinel, vanguard, alpha, recovery, stranger, insurers,
    usdc, verifier, pools, pm, escrow, buyerLock, attester, attesterDomain, quoteDomain,
    walletPass, payment, hold, quote, sign, pick, defaultPicks, create, lock, release, active, now,
  };
}
