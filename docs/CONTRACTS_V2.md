# Taint Zero contracts v2: the interface for the agents

v2 implements the Dec 4 work plan: three competing insurers, each with its own pool, sharing one policy. It also
includes the review fixes agreed with it, and the fixes from the Dec 4 review below. Source:
[`packages/contracts`](../packages/contracts). Tests: 72 passing
(`npm test`).

**Status: replaced by v3 on 2026-12-05.** Everything on this page still describes the interface, except what
[CONTRACTS_V3.md](CONTRACTS_V3.md) adds or changes (the buyer lock); the **live addresses are in CONTRACTS_V3.md**.
The v2 contracts below stay on chain but are retired: their pools were emptied into v3 and the verifier no longer
accepts them as consumers. Record: [`deployments/v2/`](../packages/contracts/deployments/v2).

v2 addresses (retired):

| Contract | EVM address | `apps/agents/.env` |
| --- | --- | --- |
| AttestationVerifier | [`0xd036d7eFBe47aA30158e1da349Ebd8Ee50b4b37B`](https://hashscan.io/testnet/contract/0xd036d7eFBe47aA30158e1da349Ebd8Ee50b4b37B) | — |
| PolicyManager | [`0x955E0e78cc846dC7F115aEE9B6002dfea84A4A60`](https://hashscan.io/testnet/contract/0x955E0e78cc846dC7F115aEE9B6002dfea84A4A60) | `POLICY_MANAGER_ADDRESS` |
| Escrow | [`0x6372A17BC69A6B81aa1606B563E47964A5044c56`](https://hashscan.io/testnet/contract/0x6372A17BC69A6B81aa1606B563E47964A5044c56) | `ESCROW_ADDRESS` |
| InsurancePool, Sentinel | [`0xceB47957700D0c3167EFe3580E01B6c4dFa93553`](https://hashscan.io/testnet/contract/0xceB47957700D0c3167EFe3580E01B6c4dFa93553) | `SENTINEL_POOL_ADDRESS` |
| InsurancePool, Vanguard | [`0x9C1AE7fC178184cEE2D6708BeA831C9698E19342`](https://hashscan.io/testnet/contract/0x9C1AE7fC178184cEE2D6708BeA831C9698E19342) | `VANGUARD_POOL_ADDRESS` |
| InsurancePool, Alpha | [`0x76D311EeE680Bce37EADc28C2ca2cf7d9D8d2ca1`](https://hashscan.io/testnet/contract/0x76D311EeE680Bce37EADc28C2ca2cf7d9D8d2ca1) | `ALPHA_POOL_ADDRESS` |

HCS topics (created 2026-12-05, only the six agents can post): requests `0.0.11742929`, quotes `0.0.11742931`,
decisions `0.0.11742934`, evidence `0.0.11742937`. They are prefilled in `apps/agents/.env.example`.

Settings: margins 10 / 20 / 5 bps and stop lines 60 / 75 / 85% (Sentinel / Vanguard / Alpha); each pool max 1,000 USDC
total and 100 USDC per trade; lock window 30 min; claim grace 3 days; max payment window 2 h. The attester is
`0xbd1B2F74936df2C4EC7a08Cf14b7e99385F60Ca6` (unchanged from v1). The v1 contracts in
[CONTRACTS_GUIDE.md](CONTRACTS_GUIDE.md) stay on chain but are no longer used.

## Changes after the review (Dec 4)

The Dec 4 review found five issues. All five are fixed, each with a test (72 passing).

| # | Issue | Fix | What the agents change |
| --- | --- | --- | --- |
| 1 | A seller could refund with an old failed payment match after a corrected payment matched | `refundOnMismatch` is **buyer-only**; the seller waits for `expire` | The seller agent drops its refund step; the buyer agent refunds on a failed match |
| 2 | Anyone holding the wallet pass could use it first with their own quotes | `PassAttestation` gains **`sellerWallet`**; `createPolicy` accepts the pass only from that seller (verifier status 11, `WrongSeller`) | The buyer agent sends **`sellerWallet`** with `buyerWallet` when it starts `pass_sbi`; the evidence service signs a wallet pass only when both are set |
| 3 | One insurer wallet that can't receive USDC blocked `release` | Margins are **credited** at release; each insurer calls **`withdrawMargin(to)`** | Insurer agents withdraw margins (for example, in their sweep); `marginOwed(insurer)` shows what's waiting |
| 4 | Swapping an insurer's pool stranded repayments | `registerInsurer` refuses a pool change while the old pool has reservations or is owed repayments (`PoolInUse`); repayments always go to the pool that carried the share | None |
| 5 | A write-off could clear another policy's debt | Debt is tracked **per policy and share** (`policyDebt`, `shareDebt`); `repay` pays policies oldest first; `confirmWriteOff` clears only that policy; `writeOff` refuses a policy that owes nothing (`NothingOwed`) | None (`debtOf` is unchanged) |

Smaller fixes:
- `deploy.ts` checks every input before it deploys anything.
- `packages/contracts/package.json` no longer starts with a byte-order mark.
- `fund-pool` with `POOL=all` puts the remainder in the last pool.

## What the agents must change

The plan said "only the interface items". These are those items, after the review.

| # | Change | In `apps/agents` | Why |
| --- | --- | --- | --- |
| 1 | `Quote` gains **`seller`** and **`tradePaise`**, signed | `src/quote.ts` `QUOTE_TYPES` and `QuoteStatement` | `claim` converts the hold's paise to USDC with `tradePaise`; it must be signed, or a seller could inflate payouts. `seller` stops anyone else using the quotes for that trade ID. |
| 2 | `createPolicy(tradeId, coverPct, coverDuration, picks, pass, passSig)`: `coverDuration` in **seconds** replaces `endTime`; **no `tradePaise` argument** (it's in the quotes) | `src/chain.ts` `POLICY_MANAGER_ABI`, `createPolicy` | The cover period starts at `release`, so a slow payment doesn't eat into it |
| 3 | The pass is the **wallet pass** (`PassAttestation`), naming the buyer and the seller | `src/chain.ts`; the buyer agent sends `buyerWallet` **and `sellerWallet`** when it starts `pass_sbi` | Open question 1 default: the policy's buyer is the wallet in the pass; only the named seller can use it |
| 4 | The seller approves **PolicyManager** for the fees and **Escrow** for the trade amount | `src/chain.ts` `createPolicy` and `lock` | Fees are held by PolicyManager until release |
| 5 | `lock` must use **exactly** the policy's amount and buyer, within **30 min** of `createPolicy` | `src/seller.ts` | Otherwise it reverts with `LockMismatch` or `LockWindowClosed` |
| 6 | `claim` may be sent by the seller **or the recovery agent** | `src/recovery.ts` (optional) | Lets an LLM agent send the claim itself (prize rule) |
| 7 | `writeOff(tradeId, evidenceHash)` by the recovery agent **proposes**; the team owner calls `confirmWriteOff(tradeId)` | `src/recovery.ts`; the web app's write-off approval | Open question 3 default |
| 8 | `close` only after `endsAt + claimGrace` (3 days) | the insurers' sweep | So a hold dated inside the cover period can still be claimed |
| 9 | Pool limits: `getPoolMetrics()` is unchanged; add `limits()` and `availableToReserve()` | `src/pools.ts` (optional) | Agents read limits, never set them |
| 10 | Margins are withdrawn with `withdrawMargin(to)`; `marginOwed(insurer)` shows what's waiting | the insurers' sweep | A wallet that can't receive USDC never blocks a release |
| 11 | `refundOnMismatch` is **buyer-only** | `src/seller.ts`, `src/buyer.ts` | A seller can't refund with a stale failed match |

## Signatures

```solidity
// ---- PolicyManager (EIP-712 domain "TaintZero Quote", version "1", chain 296, verifyingContract = PolicyManager) ----
struct Offer { uint16 coverPct; uint32 feeBps; uint32 shareBps; uint32 startRateBps; }
struct Quote { string tradeId; address insurer; address seller; uint64 tradeMicroUsdc; uint64 tradePaise; uint64 expiresAt; Offer[] offers; }
struct Pick  { Quote quote; bytes signature; uint8 offerIndex; uint32 takeShareBps; }

function createPolicy(string tradeId, uint16 coverPct, uint64 coverDuration, Pick[] picks, PassAttestation pass, bytes passSig) returns (bytes32 key)
function claim(string tradeId, HoldAttestation hold, bytes sig)          // seller or recovery agent
function close(string tradeId)                                           // anyone, after endsAt + claimGrace, no claim
function cancel(string tradeId)                                          // anyone, a policy not locked within lockWindow
function repay(uint256 amount)                                           // seller; oldest claimed policy first
function withdrawMargin(address to)                                      // insurer: its margins, to any wallet
function marginOwed(address insurer) view returns (uint256)
function policyDebt(bytes32 key) view returns (uint256)                  // what one claimed policy still owes
function writeOff(string tradeId, bytes32 evidenceHash)                  // recovery agent proposes
function confirmWriteOff(string tradeId)                                 // team owner confirms
function checkPick(address seller, uint16 coverPct, Pick pick) view returns (PickError)   // 0 = None (valid)
function getPolicy(string tradeId) view returns (Policy)
function getShares(string tradeId) view returns (Share[])
function debtOf(address seller) view returns (uint256)
function hashQuote(Quote q) view returns (bytes32)

// ---- Escrow ----
function lock(string tradeId, address buyer, uint256 amount, uint64 deadline)   // seller; deadline ≤ now + 2 h
function markPaymentStarted(string tradeId)                                     // buyer, once: +15 min
function release(string tradeId, Attestation payment, bytes sig)                // buyer or seller; payment_match pass = true
function refundOnMismatch(string tradeId, Attestation payment, bytes sig)       // buyer only; payment_match pass = false
function expire(string tradeId)                                                 // anyone, after the deadline
function getTrade(string tradeId) view returns (Trade)

// ---- InsurancePool (one per insurer) ----
function getPoolMetrics() view returns (uint256 balance, uint256 reserved)     // unchanged: U = reserved ÷ balance
function limits() view returns (uint256 maxTotal, uint256 maxPerTrade, uint16 stopLinePct)
function availableToReserve() view returns (uint256)

// ---- AttestationVerifier (domain "TaintZero Attester", verifyingContract = verifier) ----
struct PassAttestation { string tradeId; address buyerWallet; address sellerWallet; bytes32 buyerId; bool salary; bool ageVerified; uint64 proofTimestamp; uint64 attestedAt; uint64 expiresAt; }
struct Attestation     { string tradeId; string check; bool pass; bytes32 buyerId; bytes32 utrHash; bool salary; bool ageVerified; uint64 proofTimestamp; uint64 attestedAt; uint64 expiresAt; }
struct HoldAttestation { string tradeId; bytes32 holdRefHash; bytes32 utrHash; uint64 amountPaise; uint64 holdDate; uint64 attestedAt; uint64 expiresAt; }
```

The quote's EIP-712 types, for `signTypedData`:

```ts
export const QUOTE_TYPES = {
  Quote: [
    { name: 'tradeId', type: 'string' }, { name: 'insurer', type: 'address' }, { name: 'seller', type: 'address' },
    { name: 'tradeMicroUsdc', type: 'uint64' }, { name: 'tradePaise', type: 'uint64' }, { name: 'expiresAt', type: 'uint64' },
    { name: 'offers', type: 'Offer[]' },
  ],
  Offer: [
    { name: 'coverPct', type: 'uint16' }, { name: 'feeBps', type: 'uint32' }, { name: 'shareBps', type: 'uint32' }, { name: 'startRateBps', type: 'uint32' },
  ],
};
```

## Rules the contracts enforce

**createPolicy**
- **Every pick:**
  - the insurer is registered and active;
  - the signature recovers to `quote.insurer`;
  - the quote's `tradeId` and `seller` are this trade and the caller;
  - `tradeMicroUsdc` and `tradePaise` are the same in every quote;
  - the quote isn't expired;
  - `offers[offerIndex].coverPct == coverPct`;
  - `0 < takeShareBps ≤ shareBps`;
  - `10 ≤ feeBps ≤ 1000`.
- **Across picks:** shares sum to 10,000; no insurer twice; `coverPct ≤ 150`; 1–5 picks.
- **Seller:** has no unpaid claim debt.
- **Pass:** a valid wallet pass for this trade, naming the caller as `sellerWallet`.
- **Money:**
  - cover = `tradeMicroUsdc × coverPct ÷ 100`;
  - each pool reserves `cover × share ÷ 10,000` (the last pick takes the rounding), inside its limits;
  - each insurer's fee = `trade × feeBps × share ÷ 10^8`, and its margin = `trade × marginBps × share ÷ 10^8`, capped at
    the fee.

**Fees**
- PolicyManager holds them from `createPolicy` until `release`.
- At `release`: each insurer's margin is credited to it (`marginOwed`), and the rest goes to its pool. The insurer
  withdraws its margin with `withdrawMargin`.
- On `refundOnMismatch`, `expire` or `cancel`: all fees go back to the seller and every reservation is freed.

**Claim**
- The policy is active, and it's no later than `endsAt + claimGrace`.
- The hold is signed by the attester, for this trade, with a never-used `holdRefHash`.
- Its `utrHash` equals the UTR recorded at release.
- Its `holdDate` is between the start of the IST day of release and `endsAt`.
- **Payout** = min(`amountPaise × tradeMicroUsdc ÷ tradePaise`, cover), split by share and paid from each pool's
  reservation. It becomes the seller's debt to those pools.

**Repay:** pays the seller's claimed policies oldest first. Within a policy, it splits pro rata to what each pool is
still owed. Rounding never leaves dust.

**Write-off:** clears only what that policy still owes; the seller's other debts stay. The pools keep the loss, and
`evidenceHash` is emitted.

## Error codes

`PickRejected(index, PickError)`:

| Code | Meaning | Code | Meaning |
| --- | --- | --- | --- |
| 0 | None | 7 | BadOfferIndex |
| 1 | NotRegistered | 8 | CoverMismatch |
| 2 | WrongTrade | 9 | BadShare |
| 3 | WrongSeller | 10 | FeeOutOfBand |
| 4 | AmountsDiffer | 11 | BadSignature |
| 5 | Expired | 12 | DuplicateInsurer |
| 6 | TooManyOffers | | |

Verifier `AttestationRejected(Status)`:

| Code | Meaning | Code | Meaning |
| --- | --- | --- | --- |
| 0 | Valid | 6 | NotYetValid |
| 1 | BadSignature | 7 | BadValidityWindow |
| 2 | NotPassed | 8 | MissingId |
| 3 | WrongCheck | 9 | AlreadyUsed |
| 4 | WrongTrade | 10 | WrongWallet |
| 5 | Expired | 11 | WrongSeller |

Policy `Status`:

| Code | Meaning | Code | Meaning |
| --- | --- | --- | --- |
| 0 | None | 4 | Claimed |
| 1 | Created | 5 | Closed |
| 2 | Locked | 6 | Cancelled |
| 3 | Active | | |

Escrow `Status`:

| Code | Meaning |
| --- | --- |
| 0 | None |
| 1 | Locked |
| 2 | Released |
| 3 | Refunded |
| 4 | Expired |

## Gas limits on Hedera

Always send a fixed `gasLimit`:

| Call | gasLimit |
| --- | --- |
| `usdc.approve` | 1,000,000 |
| `createPolicy`, 3 picks | 3,000,000 |
| `lock`, `release`, `refundOnMismatch`, `expire` | 2,000,000 |
| `claim`, `repay`, `close`, `cancel`, `withdrawMargin` | 2,000,000 |

## Defaults set at deploy (all changeable by the team)

| Setting | Value |
| --- | --- |
| Margins | Sentinel 10, Vanguard 20, Alpha 5 bps |
| Stop lines | 60 / 75 / 85 % |
| Lock window | 30 min |
| Claim grace | 3 days |
| Cover duration | 1 h to 90 days |
| Max payment window | 2 h |
| Pool limits | `POOL_MAX_TOTAL_USDC` / `POOL_MAX_PER_TRADE_USDC` at deploy |

## Not in v2

- **No policy token.** The policy is a record in PolicyManager, and only the seller (or the recovery agent) can claim.
- **`close` isn't scheduled on-chain.** The insurers' sweep calls it (open question 2 default).
