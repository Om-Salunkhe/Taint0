# Taint Zero contracts: the team guide

Everything about the live contracts in one place: addresses, accounts, how a trade works, what to sign, the gas to
send, and which secrets go to whom. If you're building an agent, start here.

- **Status:** live on **Hedera testnet** (chain `296`) since **2026-12-04**. `npm run status`: all checks OK.
- **These are the v1 contracts, replaced by v2 on 2026-12-05.** The v2 addresses and interface are in
  [CONTRACTS_V2.md](CONTRACTS_V2.md). Build agents against v2.
- **v1 files:** machine-readable copy of this page:
  [`deployments/v1/hedera-testnet.json`](../packages/contracts/deployments/v1/hedera-testnet.json). ABIs:
  [`deployments/v1/abi/`](../packages/contracts/deployments/v1/abi).
- **How it was deployed, and how to redeploy:** [`packages/contracts/DEPLOY.md`](../packages/contracts/DEPLOY.md).

---

## 1. Addresses

### Contracts

| Contract | EVM address | HashScan |
| --- | --- | --- |
| AttestationVerifier | `0x35dcF2E5ad5BA2C2A4b2850Cf276F8D33bDD4aE0` | [open](https://hashscan.io/testnet/contract/0x35dcF2E5ad5BA2C2A4b2850Cf276F8D33bDD4aE0) |
| UnderwriterPool | `0xC7A3A9E8B4890AEc407a0D702560EDa1a986ce22` | [open](https://hashscan.io/testnet/contract/0xC7A3A9E8B4890AEc407a0D702560EDa1a986ce22) |
| TaintZeroEscrow | `0x4C8b33d2F37b3780C8b0951Df1acb98b183f7D13` | [open](https://hashscan.io/testnet/contract/0x4C8b33d2F37b3780C8b0951Df1acb98b183f7D13) |

### Token

| Token | Token ID | EVM address | Decimals |
| --- | --- | --- | --- |
| USDC (Circle, testnet) | `0.0.429274` | `0x0000000000000000000000000000000000068cDa` | 6 (1 USDC = `1_000_000`) |

### Accounts

All are ECDSA accounts. Account IDs and addresses are public; private keys are not (see section 8).

| Role | Account ID | EVM address | On-chain role |
| --- | --- | --- | --- |
| Deployer, owner, treasury | `0.0.11701457` | `0x2256220d2Dbd5cb27e452C34265d18A0A31f80d5` | Owns all 3 contracts and funds the pool |
| Evidence service signer (attester) | — (signing key only) | `0xbd1B2F74936df2C4EC7a08Cf14b7e99385F60Ca6` | The only signer the verifier trusts |
| Insurer-A | `0.0.11727204` | `0x02b88D9EBFCf351B0504f0926da57507716876c3` | Approved insurer |
| Insurer-B | `0.0.11727213` | `0x45690434f5ae1097182a9085302aae8BD77eb3D0` | Approved insurer |
| Insurer-C | `0.0.11727221` | `0x034f6bA5816Ff87C4Bd63E62767a6760A4B0695F` | Approved insurer |
| Recovery agent (`recovery.taintzero.eth`) | `0.0.11727224` | `0x4a4cBed9c79a5828aa77C000440E8ac3D62Ca91a` | Recovery agent on the pool and escrow |
| Seller (test wallet for the Seller Agent) | `0.0.11727232` | `0x6C5744FF2178599776E4477cC1cd947decD72619` | None needed: the seller is whoever the quote names |
| Buyer (test wallet for the Buyer Agent) | `0.0.11727238` | `0x9D03aF281f80404064230b0BFb7Cb27693cb1415` | None needed: checked through the wallet pass |

Every agent account:
- holds 10 testnet HBAR for gas;
- is **associated with USDC**, so it can receive it.

### Network endpoints (public, no key needed)

| What | URL |
| --- | --- |
| JSON-RPC relay (Hashio) | `https://testnet.hashio.io/api` |
| Mirror node REST | `https://testnet.mirrornode.hedera.com/api/v1` |
| Explorer | `https://hashscan.io/testnet` |
| Test HBAR | `https://portal.hedera.com` (faucet) |
| Test USDC | `https://faucet.circle.com` (Hedera Testnet; paste the **account ID**, not the 0x address) |

## 2. Settings in force

| Setting | Value | Changed by |
| --- | --- | --- |
| Pool capital | 20 USDC | Owner: `fund-pool` / `withdraw` |
| Max utilization | 80% (`8000` bps) | Owner: `pool.setLimits` |
| Max cover per trade | 10 USDC | Owner: `pool.setLimits` |
| Premium band | 0.1% – 10% of the trade amount | Fixed in the escrow |
| Payment window | 7,200 s (2 h) | Owner: `escrow.setWindows` (applies to new trades) |
| Cover period | 2,592,000 s (30 days) | Owner: `escrow.setWindows` (applies to new trades) |
| Attestation validity | 30 minutes | Fixed (evidence service and verifier) |

With 20 USDC in the pool, at most **16 USDC of cover** can be locked across all open trades at once.

## 3. How a trade works

```
Buyer Agent ── pass_sbi (with buyerWallet) ──▶ evidence service ──▶ walletPass (signed)
Insurer-A/B/C ── read pool.poolState(), price, sign Quote ──▶ HCS Quotes Topic
Seller Agent ── pick lowest valid quote (escrow.checkQuote) ──▶ escrow.acceptOfferAndLock(quote, sig, pass, passSig)
                    USDC: trade amount → escrow · margin → insurer wallet · risk fee → pool · cover locked in pool
Buyer pays INR over UPI ── upi_sent_sbi + upi_received_sbi ──▶ evidence service ──▶ payment attestation
Anyone ── escrow.releaseEscrow(tradeKey, payment) ──▶ USDC → buyer; the cover period starts
Then:
  lien on the seller ── hold attestation ──▶ Recovery agent: escrow.claimHold ──▶ pool pays the seller upfront
                                             later: pool.recordRecovery as the money comes back
  no claim in 30 days ──▶ anyone: escrow.closePolicy ──▶ cover unlocked
  buyer never paid (after 2 h) ──▶ seller: escrow.refundSeller ──▶ USDC back (premium not refunded)
```

Trade status (`escrow.getTrade(tradeKey).status`):
- `0` None
- `1` Locked
- `2` Released
- `3` Refunded
- `4` Claimed
- `5` Closed

Trade key: `tradeKey = keccak256(utf8(tradeId))`, also available as `escrow.tradeKeyOf(tradeId)`. Use the **same**
`tradeId` string in the evidence service, the quote and the contracts.

INR and USDC: the evidence service checks the INR amount (`amountInr`); the escrow moves the USDC amount
(`tradeAmount`). The rate between them is agreed off-chain.

## 4. Function reference

### TaintZeroEscrow

| Function | Caller | What it does |
| --- | --- | --- |
| `acceptOfferAndLock(quote, quoteSig, pass, passSig)` | The seller in `quote.seller` | Checks the quote and the buyer's wallet pass, takes `tradeAmount + premiumAmount` from the seller, pays margin and fee, locks cover |
| `releaseEscrow(tradeKey, payment, sig)` | Anyone | With a valid `payment_match` attestation, sends the USDC to the buyer |
| `refundSeller(tradeKey)` | Seller, after the payment window | Returns the USDC; the premium stays paid |
| `claimHold(tradeKey, hold, sig)` | Recovery agent or seller | With a valid `hold_demo` attestation, the pool pays the seller the cover |
| `closePolicy(tradeKey)` | Anyone, after the cover period | Unlocks the cover |
| `checkQuote(quote, sig)` view | Anyone | `0` = valid; otherwise the `QuoteStatus` code below |
| `getTrade(tradeKey)` view | Anyone | The full trade record |
| `hashQuote(quote)`, `tradeKeyOf(id)`, `domainSeparator()` views | Anyone | Helpers |
| `setInsurer`, `setRecoveryAgent`, `setWindows`, `associateUsdc` | Owner | Admin |

`QuoteStatus` codes:

| Code | Name | Code | Name |
| --- | --- | --- | --- |
| 0 | Valid | 5 | TradeExists |
| 1 | BadSignature | 6 | BadAmounts |
| 2 | NotApprovedInsurer | 7 | BadSplit |
| 3 | Expired | 8 | PremiumTooLow |
| 4 | NonceUsed | 9 | PremiumTooHigh |

### UnderwriterPool

| Function | Caller | What it does |
| --- | --- | --- |
| `poolState()` view | Anyone (insurers) | `(total, locked, receivable, utilizationBps, maxUtilizationBps, maxCover)` |
| `utilizationBps()`, `freeAssets()`, `receivableOf(tradeKey)` views | Anyone | Pool numbers |
| `recordRecovery(tradeKey, amount)` | Recovery agent (after `usdc.approve(pool, amount)`) | Repays a claim; lowers `recoveryReceivable` |
| `deposit`, `withdraw`, `setLimits`, `setEscrow`, `setRecoveryAgent`, `associateUsdc` | Owner | Treasury and admin |
| `lockCollateral`, `releaseCollateral`, `receiveRiskFee`, `payoutUpfrontClaim` | Escrow only | Called by the escrow |

### AttestationVerifier

| Function | Caller | What it does |
| --- | --- | --- |
| `checkWalletPass(tradeKey, buyer, pass, sig)` view | Anyone | Dry run of a wallet pass; `0` = valid |
| `checkAttestation(kind, tradeKey, a, sig)` view | Anyone | Dry run of a pass (0), payment (1) or hold (2) attestation |
| `verifyWalletPass`, `verifyPayment`, `verifyHold` | Escrow only | Consume a proof (one use) |
| `setAttester`, `setEscrow` | Owner | Admin |

Verifier `Status` codes:

| Code | Name | Code | Name |
| --- | --- | --- | --- |
| 0 | Valid | 6 | NotYetValid |
| 1 | BadSignature | 7 | BadValidityWindow |
| 2 | NotPassed | 8 | MissingId |
| 3 | WrongCheck | 9 | AlreadyUsed |
| 4 | WrongTrade | 10 | WrongWallet |
| 5 | Expired | | |

### Events to watch

- **Escrow:** `TradeLocked`, `TradeReleased`, `TradeRefunded`, `HoldClaimed`, `PolicyClosed`, `InsurerUpdated`.
- **Pool:** `CollateralLocked`, `CollateralReleased`, `RiskFeeReceived`, `ClaimPaid`, `RecoveryRecorded`, `Deposited`,
  `Withdrawn`.
- **Verifier:** `AttestationConsumed`.

## 5. Signed messages (EIP-712)

### Insurer quote (insurers sign; the escrow checks)

```
domain { name: "TaintZero Escrow", version: "1", chainId: 296,
         verifyingContract: 0x4C8b33d2F37b3780C8b0951Df1acb98b183f7D13 }
Quote(string tradeId, address insurer, address seller, address buyer, uint256 tradeAmount, uint256 coverAmount,
      uint256 premiumAmount, uint256 insurerMargin, uint256 poolRiskFee, uint64 expiry, uint256 nonce)
```

Rules the escrow enforces:
- the signer is `insurer`, and `insurer` is approved;
- `expiry` (unix seconds) hasn't passed;
- `nonce` is unused for that insurer;
- the `tradeId` hasn't been locked before;
- `0 < coverAmount ≤ tradeAmount`, and `coverAmount ≤` the pool's max cover;
- `premiumAmount = insurerMargin + poolRiskFee`;
- the premium is 0.1% – 10% of `tradeAmount`.

### Wallet pass (evidence service signs; the verifier checks)

```
domain { name: "TaintZero Attester", version: "1", chainId: 296,
         verifyingContract: 0x35dcF2E5ad5BA2C2A4b2850Cf276F8D33bDD4aE0 }
PassAttestation(string tradeId, address buyerWallet, bytes32 buyerId, bool salary, bool ageVerified,
                uint64 proofTimestamp, uint64 attestedAt, uint64 expiresAt)
```

The service issues it only when `pass_sbi` passes **and** the request sent `buyerWallet`. `buyerWallet` must equal
`quote.buyer`.

### Payment and hold attestations (evidence service signs; the verifier checks)

```
Attestation(string tradeId, string check, bool pass, bytes32 buyerId, bytes32 utrHash, bool salary, bool ageVerified,
            uint64 proofTimestamp, uint64 attestedAt, uint64 expiresAt)
```

- **Payment:** `check = "payment_match"` (`GET /v1/trades/:id` → `payment.attestation`).
- **Hold:** `check = "hold_demo"`, which isn't built yet (section 9).

## 6. Code for agents (ethers v6)

Copy `deployments/v1/hedera-testnet.json` and `deployments/v1/abi/*.json` into your agent project.

```ts
import { Contract, JsonRpcProvider, Wallet } from 'ethers';
import d from './hedera-testnet.json' with { type: 'json' };
import escrowAbi from './abi/TaintZeroEscrow.json' with { type: 'json' };
import poolAbi from './abi/UnderwriterPool.json' with { type: 'json' };

const provider = new JsonRpcProvider('https://testnet.hashio.io/api', 296);
const wallet = new Wallet(process.env.AGENT_PRIVATE_KEY!, provider); // your own agent's key, from your .env
const escrow = new Contract(d.contracts.TaintZeroEscrow, escrowAbi, wallet);
const pool = new Contract(d.contracts.UnderwriterPool, poolAbi, provider);
const usdc = new Contract(d.usdc.address, ['function approve(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)'], wallet);

// Insurer: read U, price, sign. Example: 5 USDC trade, 2% premium = 0.10 USDC (0.025 margin + 0.075 pool fee).
const [total, locked, , uBps] = await pool.poolState();
const quote = {
  tradeId: 'trade-001',
  insurer: wallet.address,
  seller: '0x6C5744FF2178599776E4477cC1cd947decD72619',
  buyer: '0x9D03aF281f80404064230b0BFb7Cb27693cb1415',
  tradeAmount: 5_000_000n,
  coverAmount: 5_000_000n,
  premiumAmount: 100_000n,
  insurerMargin: 25_000n,
  poolRiskFee: 75_000n,
  expiry: Math.floor(Date.now() / 1000) + 600,
  nonce: BigInt(Date.now()),
};
const quoteSig = await wallet.signTypedData(d.eip712.quote.domain, d.eip712.quote.types, quote);

// Seller Agent: keep only valid quotes, pick the cheapest, then approve and lock (fixed gas limits!).
if ((await escrow.checkQuote(quote, quoteSig)) !== 0n) throw new Error('invalid quote');
await (await usdc.approve(d.contracts.TaintZeroEscrow, quote.tradeAmount + quote.premiumAmount, { gasLimit: 1_000_000 })).wait();
await (await escrow.acceptOfferAndLock(quote, quoteSig, walletPass.statement, walletPass.signature, { gasLimit: 2_000_000 })).wait();

// Anyone, once the evidence service has the payment attestation:
const { payment } = await fetch(`${EVIDENCE_URL}/v1/trades/trade-001`).then((r) => r.json());
await (await escrow.releaseEscrow(await escrow.tradeKeyOf('trade-001'), payment.attestation.statement, payment.attestation.signature, { gasLimit: 1_000_000 })).wait();
```

**HCS (Hedera SDK)** for quotes and dossiers: use the agent's account ID and its key as an **ECDSA** key:
`Client.forTestnet().setOperator(AccountId.fromString('0.0.1172…'), PrivateKey.fromStringECDSA(process.env.AGENT_PRIVATE_KEY))`.
The Quotes Topic isn't created yet: whoever builds the insurers creates it once and adds its ID here.

## 7. Gas limits (always send one)

Hedera can't estimate gas for calls that move USDC through the token service. Send a fixed `gasLimit`:

| Call | gasLimit |
| --- | --- |
| `usdc.approve(...)` | 1,000,000 |
| `escrow.acceptOfferAndLock(...)` | 2,000,000 |
| `escrow.releaseEscrow` / `refundSeller` / `claimHold` / `closePolicy` | 1,000,000 |
| `pool.recordRecovery(...)` | 1,000,000 |
| Owner admin calls (`setInsurer`, `setLimits`, …) | 400,000 |
| USDC association (`associate()` on the token, or `associateUsdc`) | 1,000,000 |

Hedera charges at least 80% of the gas limit, so don't send far more than this. 10 HBAR covers many calls.

## 8. Secrets: what to send, to whom, how

### Send in a private DM: one key per person, only their own

| Person | Send them | They use it for |
| --- | --- | --- |
| Insurer-A builder | Insurer-A private key (account `0.0.11727204`) | Signing quotes, posting to HCS; receives its margin |
| Insurer-B builder | Insurer-B private key (`0.0.11727213`) | Same |
| Insurer-C builder | Insurer-C private key (`0.0.11727221`) | Same |
| Recovery agent builder | Recovery private key (`0.0.11727224`) | `claimHold`, `recordRecovery`, HCS dossiers |
| Seller Agent builder | Seller private key (`0.0.11727232`) | `approve` + `acceptOfferAndLock`, `refundSeller` |
| Buyer Agent builder | Buyer private key (`0.0.11727238`) | Only if their agent sends transactions (for example `releaseEscrow`); it receives USDC either way |

The keys are in `packages/contracts/agents.local.json` on the deployer's machine. That file is gitignored and never
leaves that machine.

How to send:
1. One DM per person, holding only the key, no other context.
2. Ask them to put it in `apps/agents/.env` (gitignored) under that agent's key name from section 9, for example
   `SENTINEL_PRIVATE_KEY=0x…` next to `SENTINEL_ACCOUNT_ID=0.0.11727204` (the ID isn't secret).
   - Whoever runs all six agents on one machine needs all six keys.
   - Whoever runs the evidence service needs `apps/evidence/.env` (below).
3. Delete the message from both sides once they've saved it.

### Never send to anyone

| Secret | Why |
| --- | --- |
| Deployer private key (`0.0.11701457`) and the Hardhat keystore password | Owns all 3 contracts and the pool's capital: it can approve insurers, change limits and withdraw. |
| `ATTESTER_PRIVATE_KEY` (in `apps/evidence/.env`) | Anyone with it can forge bank proofs the contracts accept. |
| `ATTESTER_ID_SALT` | Changing or leaking it breaks or exposes buyer IDs. |
| `RECLAIM_ORG_SECRET` | The Reclaim org key, with a small quota (about 6 verifications). |

**One evidence service, one place.** Run the evidence service only on the deployer's machine, or one shared server
with that `.env`. Builders call its HTTP API; they don't run their own copy.
- A copy started with a different `ATTESTER_PRIVATE_KEY` signs proofs the verifier rejects (`BadSignature`).
- If a builder must reach it from another machine, expose port 4000 through a tunnel and add their origin to
  `CORS_ORIGINS`. Don't share the `.env`.

### Not secret: fine in the repo and in group chats

- All contract, token and account addresses and IDs in this guide.
- The attester's address `0xbd1B…0Ca6`.
- The ABIs and `deployments/hedera-testnet.json`.
- The RPC, mirror node and explorer URLs.

Each builder uses their **own** LLM API key for their agent. Those aren't shared either.

### If a key leaks

- **Agent key:**
  1. The owner removes that role (`escrow.setInsurer(addr, false)`, or `setRecoveryAgent(newAddr)` on both contracts).
  2. Create a fresh account and associate it with USDC (`npm run associate` with `ACCOUNT_PRIVATE_KEY`).
  3. Approve the new address.
- **Attester key:** the owner calls `verifier.setAttester(newSigner)` after putting a new `ATTESTER_PRIVATE_KEY` in the
  evidence service. Proofs signed with the old key stop working at once.

## 9. For the agents team: plugging `apps/agents` into these contracts

`apps/agents` was written before the contracts existed, against a planned interface (`src/chain.ts`, `src/quote.ts`,
`README.md` → "Contracts (Dev A)"). **The deployed contracts are the reference**: change the agents to the table below.

### `.env` of `apps/agents`: use these accounts (the insurers are already approved on-chain)

| Agent `.env` key | Value | Private key (DM, see section 8) |
| --- | --- | --- |
| `SENTINEL_ACCOUNT_ID` | `0.0.11727204` (Insurer-A, `0x02b8…76c3`) | `SENTINEL_PRIVATE_KEY` = Insurer-A key |
| `VANGUARD_ACCOUNT_ID` | `0.0.11727213` (Insurer-B, `0x4569…b3D0`) | `VANGUARD_PRIVATE_KEY` = Insurer-B key |
| `ALPHA_ACCOUNT_ID` | `0.0.11727221` (Insurer-C, `0x034f…695F`) | `ALPHA_PRIVATE_KEY` = Insurer-C key |
| `RECOVERY_ACCOUNT_ID` | `0.0.11727224` | `RECOVERY_PRIVATE_KEY` = Recovery key |
| `SELLER_ACCOUNT_ID` | `0.0.11727232` | `SELLER_PRIVATE_KEY` = Seller key |
| `BUYER_ACCOUNT_ID` | `0.0.11727238` | `BUYER_PRIVATE_KEY` = Buyer key |
| `ATTESTER_ADDRESS` | `0xbd1B2F74936df2C4EC7a08Cf14b7e99385F60Ca6` | — |
| `ESCROW_ADDRESS` | `0x4C8b33d2F37b3780C8b0951Df1acb98b183f7D13` (TaintZeroEscrow) | — |
| `POLICY_MANAGER_ADDRESS` | Same as `ESCROW_ADDRESS`: the escrow also holds the policy logic | — |
| `SENTINEL/VANGUARD/ALPHA_POOL_ADDRESS` | All three: `0xC7A3A9E8B4890AEc407a0D702560EDa1a986ce22` (one shared pool) | — |

**Account reuse:**
- `scripts/setup-testnet.ts` would create **new** agent accounts. Only these six are approved and associated with
  USDC.
- Either use it just for the four topics and keep these account IDs, or have the owner approve the new insurer
  addresses (`escrow.setInsurer`).

### Planned interface → deployed contracts

| `apps/agents` expects | Deployed | Change in the agents |
| --- | --- | --- |
| `Escrow.lock` + `PolicyManager.createPolicy(tradeId, coverPct, endTime, Pick[], pass, passSig)` | `TaintZeroEscrow.acceptOfferAndLock(quote, quoteSig, walletPass, passSig)`: one call locks the trade **and** insures it | The seller approves the escrow for `tradeAmount + premiumAmount`, then makes one call |
| `Quote(tradeId, insurer, tradeMicroUsdc, expiresAt, Offer[] offers)`, domain `TaintZero Quote` | `Quote(tradeId, insurer, seller, buyer, tradeAmount, coverAmount, premiumAmount, insurerMargin, poolRiskFee, expiry, nonce)`, domain `TaintZero Escrow`, `verifyingContract` = escrow | Each insurer signs **one** priced quote per trade (no offer menu). The seller takes **one** insurer's quote (no co-insurance shares). See section 5. |
| `InsurancePool.getPoolMetrics() → (balance, reserved)`, one pool per insurer | `UnderwriterPool.poolState() → (total, locked, receivable, uBps, maxUBps, maxCover)`, **one shared pool** | `balance = total`, `reserved = locked`. `U` is shared across insurers. |
| `markPaymentStarted(tradeId)` | — | Drop it, or keep it off-chain (HCS evidence topic) |
| `Escrow.release(tradeId, payment, sig)` | `releaseEscrow(tradeKey, payment, sig)`, with `tradeKey = keccak256(utf8(tradeId))` | Pass the key, not the string |
| `refundOnMismatch(...)`, `expire(tradeId)` | `refundSeller(tradeKey)`: the seller only, after the 2 h payment window | One refund path |
| `PolicyManager.claim(tradeId, HoldAttestation, sig)` | `claimHold(tradeKey, Attestation, sig)` with `check = "hold_demo"` | **Format gap**, see below |
| `close(tradeId)` | `closePolicy(tradeKey)` after the cover period | Rename |
| `repay(amount)` | `UnderwriterPool.recordRecovery(tradeKey, amount)`, recovery agent, after `usdc.approve(pool, amount)` | Per trade, not a lump sum |
| `writeOff(tradeId, evidenceHash)` (human co-signed) | — | Not on-chain yet; keep the co-signed write-off off-chain |
| Pass = plain `Attestation` | Pass = **wallet pass**: start `pass_sbi` with `buyerWallet` = the buyer's EVM address; use `walletPass` from the proof | `buyerWallet` must equal `quote.buyer` |
| Attestation domain with no `verifyingContract` | The verifier checks the domain **with** `verifyingContract = 0x35dc…4aE0` | Run the evidence service with `ATTESTER_VERIFYING_CONTRACT=0x35dcF2E5ad5BA2C2A4b2850Cf276F8D33bDD4aE0`. The agents read the domain from `GET /v1/attester`, so they follow automatically. |

### The one real gap: the hold format

- The evidence service on `master` signs a hold as the new **`HoldAttestation`** type (`holdRefHash`, `utrHash`,
  `amountPaise`, `holdDate`).
- The deployed verifier's `verifyHold` expects the older `Attestation` with `check = "hold_demo"`.
- So **claims can't go through on-chain until the verifier accepts `HoldAttestation`**.
- That needs a small contract change and a redeploy of the verifier and the escrow.
- Everything before the claim works today: pass, quote, lock, payment, release, refund and close.

## 10. Operations (from `packages/contracts`, deployer only)

| Command | What it does |
| --- | --- |
| `npm run status` | Read-only health check: wiring, roles, associations, pool numbers. Run it anytime. |
| `$env:AMOUNT_USDC="20"; npm run fund-pool` | The treasury deposits more USDC (get it from the Circle faucet first). |
| `$env:ACCOUNT_PRIVATE_KEY="0x…"; npm run associate` | Associates any ECDSA account with USDC. |
| `$env:VERIFIER_ADDRESS="0x35dc…4aE0"; npm run crosscheck` | Checks that the evidence service and the verifier agree. |
| `npm test` | 82 local tests (mock USDC, mock HTS). |

Install with `npm install --workspaces=false`: the repo root is a Bun workspace. Scripts ask for the Hardhat keystore
password.

## 11. What isn't done yet

| Item | Effect |
| --- | --- |
| Verifier support for `HoldAttestation` | `claimHold` can't run on testnet yet (section 9). Claims and recovery are covered by the local tests. |
| Agents on the deployed interface | `apps/agents` still calls the planned interface; section 9 lists the changes. |
| HCS topics | Created 2026-12-05: requests `0.0.11742929`, quotes `0.0.11742931`, decisions `0.0.11742934`, evidence `0.0.11742937` (see `apps/agents/README.md`). |
| Seller wallet USDC | `0.0.11727232` needs faucet USDC (trade amount + premium) before the first trade. |
| Reclaim quota | Each real `pass_sbi` / UPI proof uses one of about 6 verifications left this month. |
| 24h reusable pass, ENS names, ERC-8004 identity | Later build steps. |

## 12. If the contracts are redeployed

Every address in this guide and in `deployments/hedera-testnet.json` changes. After a redeploy:
1. Update `ATTESTER_VERIFYING_CONTRACT` in `apps/evidence/.env` and run `crosscheck`.
2. Fund the new pool.
3. Approve the insurers again. `npm run deploy` does this when `INSURER_ADDRESSES` and `RECOVERY_AGENT` are set.
4. Update this guide and send the new `hedera-testnet.json` to the builders. Agents must re-sign quotes, because the
   escrow's address is part of the quote domain.
