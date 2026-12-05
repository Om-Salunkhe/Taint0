# Taint Zero contracts v3: the buyer lock

v3 is v2 ([CONTRACTS_V2.md](CONTRACTS_V2.md)) plus the buyer lock and the buyer verdict from
[BUYER_LOCK_INTERFACE.md](BUYER_LOCK_INTERFACE.md). Everything in v2 still holds unless this page says otherwise. With
`lockBps = 0` in every offer, v3 behaves exactly like v2 (all 72 v2 tests pass unchanged).

**Status:** live on **Hedera testnet** (chain `296`) since **2026-12-05**. 93 tests pass; `npm run status` and
`npm run crosscheck`: all OK. Pools funded with the 20 USDC moved from v2 (about 6.67 each). Machine-readable copy:
[`deployments/hedera-testnet.json`](../packages/contracts/deployments/hedera-testnet.json); ABIs in
[`deployments/abi/`](../packages/contracts/deployments/abi). The agents must sign the new `Offer` (with `lockBps`)
from now on: v3 rejects the old one.

| Contract | EVM address | `apps/agents/.env` |
| --- | --- | --- |
| AttestationVerifier (kept from v2) | [`0xd036d7eFBe47aA30158e1da349Ebd8Ee50b4b37B`](https://hashscan.io/testnet/contract/0xd036d7eFBe47aA30158e1da349Ebd8Ee50b4b37B) | — |
| PolicyManager | [`0xEeA3662fd0f5DDa5DeaFC26C5Da0eC9605C4F8B0`](https://hashscan.io/testnet/contract/0xEeA3662fd0f5DDa5DeaFC26C5Da0eC9605C4F8B0) | `POLICY_MANAGER_ADDRESS` |
| Escrow | [`0x1e996D9323085C90969404eE71fDf7178820EB5a`](https://hashscan.io/testnet/contract/0x1e996D9323085C90969404eE71fDf7178820EB5a) | `ESCROW_ADDRESS` |
| BuyerLock | [`0xdEdFF856e37c234612B5686CD60f9921486D8935`](https://hashscan.io/testnet/contract/0xdEdFF856e37c234612B5686CD60f9921486D8935) | `BUYER_LOCK_ADDRESS` |
| InsurancePool, Sentinel | [`0x88632eDD9d7DBb4D55660fB8c8Bc86322e0f1D8b`](https://hashscan.io/testnet/contract/0x88632eDD9d7DBb4D55660fB8c8Bc86322e0f1D8b) | `SENTINEL_POOL_ADDRESS` |
| InsurancePool, Vanguard | [`0x572D967fC6789eaF9e4f05Fc80efCE46F37d864a`](https://hashscan.io/testnet/contract/0x572D967fC6789eaF9e4f05Fc80efCE46F37d864a) | `VANGUARD_POOL_ADDRESS` |
| InsurancePool, Alpha | [`0x66008623fC82554750F814D31b708E7935b988ca`](https://hashscan.io/testnet/contract/0x66008623fC82554750F814D31b708E7935b988ca) | `ALPHA_POOL_ADDRESS` |

Unchanged: the HCS topics, the attester (`0xbd1B2F74936df2C4EC7a08Cf14b7e99385F60Ca6`), the insurer, buyer, seller and
recovery accounts, and every v2 setting. New settings: max lock 3000 bps (30%), review period 14 days.

## What each contract does

| Contract | What it does |
| --- | --- |
| `AttestationVerifier` | Checks the evidence service's signed statements (wallet pass, payment match, hold). Each is used once. Unchanged. |
| `InsurancePool` (×3) | One insurer's capital: reserves cover, pays claims, takes fees and repayments. New: `receiveForfeit`. |
| `PolicyManager` | Insures a trade with signed quotes, holds the fees, pays claims and tracks the seller's debt. New: `Offer.lockBps`, `lockBpsOf`, `buyerDebt`, claim takes the lock first, repay goes to the buyer first. |
| `Escrow` | Holds the seller's USDC until the UPI payment is proven. New: `release` keeps the lock back and sends it to BuyerLock. |
| `BuyerLock` (new) | Holds the buyer's lock and the buyer's money waiting on a verdict. Pays a claim from the lock first, gives an unused lock back after the claim window, runs the review, credits the buyer. |

## The quote: one new signed field

```
Offer(uint16 coverPct,uint32 feeBps,uint32 shareBps,uint32 startRateBps,uint16 lockBps)
Quote(string tradeId,address insurer,address seller,uint64 tradeMicroUsdc,uint64 tradePaise,uint64 expiresAt,Offer[] offers)Offer(...)
```

- Domain unchanged: `TaintZero Quote`, version `1`, chain 296, `verifyingContract` = the new PolicyManager.
- `lockBps` must be ≤ `maxLockBps()` (3000 = 30%), or the pick fails with `PickRejected(i, 13)` (`LockTooHigh`, new
  last value of `PickError`).
- The policy takes the **highest** `lockBps` among the seller's picks: `lockBpsOf(bytes32 key) → uint16`.

## Money flow with a lock

10 USDC trade, 20% lock:

1. `release`: the buyer gets 8, BuyerLock holds 2 (`LockHeld`). Escrow's `Released` event now carries the 8.
2. No claim: after `endsAt + claimGrace`, anyone calls `BuyerLock.releaseLocked(tradeId)` and the buyer gets the 2.
   Works whether or not `close` ran first. Not while a review is open, not after a forfeit, once.
3. Claim of 6: 2 from the lock, 4 from the pools by share. The seller owes 6: `buyerDebt = 2`, `Σ shareDebt = 4`,
   `policyDebt = 6`. Every pool's reservation is freed even if the lock paid everything. A review opens.
4. `repay`: the buyer's 2 first, then the pools. The buyer's part is **held** while the review is open, **credited**
   (`buyerOwed`) once returned, or sent **to the pools** once forfeited. Pools only ever book their own part as
   `receiveRepayment`.
5. `confirmWriteOff` clears `buyerDebt` and the share debts together.

Refund, expiry and cancel never create a lock: the seller gets the whole amount back, as in v2.

## The verdict

`enum Disposition { None, Pending, Returned, Forfeited }` (neutral names on purpose: the buyer's wallet is public).

```
claim (lock > 0, not Forfeited) ─▶ Pending (fresh deadline, old proposal dropped)
openReview (recovery agent, once per trade, lock held, before endsAt + claimGrace) ─▶ Pending
Pending ─ proposeForfeit (recovery agent) ─ confirmForfeit (owner, before the deadline) ─▶ Forfeited: held + unused lock → pools
Pending ─ confirmReturn (owner, any time) ─────────────────────────────────────────────▶ Returned: held → buyerOwed
Pending ─ finalizeReview (anyone, after the deadline, even with a proposal waiting) ───▶ Returned
```

- `Forfeited` is final. A later claim is paid by the pools alone and opens nothing.
- `Returned` with no claim keeps the unused lock for `releaseLocked` (or a later claim, which opens a fresh review).
- The buyer takes what it is owed with `withdrawBuyer(to)`, to any wallet. A buyer wallet that can't receive USDC never
  blocks a claim, a repayment or a verdict.
- Review period: `reviewPeriod()`, set by the owner (`setReviewPeriod`, above 0). Deploy default 14 days.

## New functions and events

**BuyerLock**

```solidity
function releaseLocked(string tradeId) external;                          // anyone, after endsAt + claimGrace
function openReview(string tradeId, bytes32 evidenceHash) external;       // recovery agent
function proposeForfeit(string tradeId, bytes32 evidenceHash) external;   // recovery agent
function confirmForfeit(string tradeId) external;                         // owner
function confirmReturn(string tradeId) external;                          // owner
function finalizeReview(string tradeId) external;                         // anyone, after the deadline
function withdrawBuyer(address to) external;                              // buyer
function setReviewPeriod(uint64 seconds_) external;                       // owner

function lockedOf(string tradeId) view returns (uint256 amount, uint64 releasableAt)  // amount 0 once used/released/forfeited
function reviewOf(string tradeId) view returns (Disposition state, uint64 deadline, bytes32 proposedEvidence)
function heldOf(bytes32 key) view returns (uint256)
function buyerOwed(address buyer) view returns (uint256)
function getLock(bytes32 key) view returns (Lock)   // buyer, state, reviewOpened, deadline, locked, held, proposal
function accounted() view returns (uint256)         // Σ locked + Σ held + Σ buyerOwed

event LockHeld(bytes32 indexed key, address indexed buyer, uint256 amount);
event LockUsed(bytes32 indexed key, address indexed seller, uint256 amount);
event LockReleased(bytes32 indexed key, address indexed buyer, uint256 amount);
event LockRepaid(bytes32 indexed key, address indexed buyer, uint256 amount);
event ReviewOpened(bytes32 indexed key, bytes32 evidenceHash, uint64 deadline);   // evidenceHash 0 when a claim opened it
event ForfeitProposed(bytes32 indexed key, bytes32 evidenceHash);
event ReviewDecided(bytes32 indexed key, Disposition result, uint256 amount);
event BuyerCredited(bytes32 indexed key, address indexed buyer, uint256 amount);
event BuyerWithdrawn(address indexed buyer, address indexed to, uint256 amount);
```

**PolicyManager**: `lockBpsOf(bytes32)`, `buyerDebt(bytes32)`, `maxLockBps()`, `buyerLock()`, `setBuyerLock`,
`setMaxLockBps` (owner), `onForfeit` (BuyerLock only). Events `PolicyLockSet(key, lockBps)`, `ForfeitPaid(key, pool, amount)`,
`BuyerLockSet`, `MaxLockBpsSet`. `debtOf` and `policyDebt` now include the buyer part.

**InsurancePool**: `receiveForfeit(bytes32 key, uint256 amount)` (PolicyManager only; raises `balance`, leaves
`receivable`), event `ForfeitReceived(key, amount)`.

`getPolicy` and the `Policy` struct are unchanged, so the agents' existing tuple still decodes.

## Where v3 differs from the interface proposal

| Proposal | Built | Why |
| --- | --- | --- |
| Escrow keeps the lock; `Escrow.useLock`, `Escrow.releaseLocked` | **BuyerLock** holds the lock; `BuyerLock.onClaim`, `BuyerLock.releaseLocked` | PolicyManager is 19.9 KB of 24 KB; one contract holds all the buyer's money, so one invariant covers it |
| Forfeit split by the pools themselves | BuyerLock sends to PolicyManager, which splits by `shareBps` (remainder to the last share) and calls `receiveForfeit` | The pools keep a single caller (PolicyManager) |
| Policy stores `lockBps` | Separate `lockBpsOf` mapping | Keeps the `Policy` tuple the agents decode unchanged |

## How v3 was deployed

New PolicyManager, Escrow, BuyerLock and pools (pools are bound to one PolicyManager). The verifier and the HCS topics
stayed: `VERIFIER_ADDRESS=<live verifier>` reused it, so `apps/evidence/.env` needed no change. Then
`scripts/retire-v2.ts` withdrew the v2 pools' free USDC and removed the v2 PolicyManager and Escrow as verifier
consumers, and `npm run fund-pool` put the 20 USDC into the v3 pools. See
[packages/contracts/DEPLOY.md](../packages/contracts/DEPLOY.md).

## What the agents change afterwards (Om)

- `quote.ts`: add `{ name: 'lockBps', type: 'uint16' }` to the `Offer` type; insurers put `lockBps` in each offer.
- `chain.ts`: `OFFER` tuple gets `uint16 lockBps`; add the BuyerLock ABI (`releaseLocked`, `withdrawBuyer`, `lockedOf`,
  `buyerOwed`, `reviewOf`; recovery: `openReview`, `proposeForfeit`) and `BUYER_LOCK_ADDRESS`.
- `messages.ts`: the topic `Offer` carries `lockBps`.
- Recovery agent: `proposeForfeit` only after a team member approves; insurers ban a buyer only on `Forfeited`.
