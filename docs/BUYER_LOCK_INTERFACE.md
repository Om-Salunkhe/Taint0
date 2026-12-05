# Buyer lock: proposed contract interface

A proposal for the contract changes in [PLAN.md](PLAN.md), sections 3 and 5. Nothing here is built or agreed. The
agents make no lock calls until the contracts exist: they never pretend a contract step happened.

Revised 5 December 2026 to settle the seller's debt, how Escrow reads the lock and release after a policy closes, and to
add the [buyer verdict](#buyer-verdict-victim-or-scammer): a scammer's money goes to the pools, not back to the buyer.

## What changes

| Where                 | Change |
| --------------------- | ------ |
| `Offer`               | Add `uint16 lockBps`: `Offer(uint16 coverPct,uint32 feeBps,uint32 shareBps,uint32 startRateBps,uint16 lockBps)`. It is signed, so the `Quote` type hash changes. |
| `PolicyManager`       | `maxLockBps` set by the owner (proposal: 3000). `createPolicy` refuses an offer above it and stores the **highest** `lockBps` among the picks on the policy. |
| `Escrow.release`      | Reads `PolicyManager.lockBpsOf(key)`, sends the buyer `amount − locked`, where `locked = amount × lockBps / 10000` (rounded down), and keeps `locked`. |
| `PolicyManager.claim` | Takes `min(payout, locked)` from Escrow first and sends it to the seller; the pools pay the remainder by share. The payout stays `min(amount held, cover)`. |
| Unused lock           | Whatever a claim leaves is **held**, not sent: it follows the [buyer verdict](#buyer-verdict-victim-or-scammer). |
| `Escrow.releaseLocked(string tradeId)` | Anyone may call it once `block.timestamp > endsAt + claimGrace`, the policy has no claim and no review is open or forfeited. Sends the lock to the buyer, once. |
| `repay`               | For each claimed policy, repays the buyer's taken lock first, then the pools. Where the buyer's portion goes depends on the verdict. |
| `writeOff`            | Clears the policy's whole debt. The buyer's taken lock is lost along with the pools' share. |
| Off switch            | `lockBps = 0` behaves exactly as v2 does today. |

## Rules to get right

**The seller owes the whole payout.** `claim` adds the lock part **and** the pool part to `debtOf` and `policyDebt`.
`buyerDebt` is the portion of `policyDebt` taken from the buyer's lock; `shareDebt` and `poolDebt` cover only the pools. So:
`policyDebt = buyerDebt + sum of shareDebt`. A seller with either kind of debt cannot insure a new trade.

**Repayments are booked by where the money came from.** Only the pool portion goes to `receiveRepayment`, so a pool's
`receivable` never includes money it didn't pay. The buyer's portion is held, credited to the buyer or forfeited, by
verdict. `repay` never sends USDC to the buyer's wallet directly.

**Every pool is still settled.** `claim` calls `pool.pay` for each share even when the lock covers the whole payout.
`pay` with 0 already frees the reservation without moving money.

**`close` must not strand the lock.** Closing and releasing are due at the same time and either may happen first.
`releaseLocked` works while the policy is `Active` or `Closed`.

**No lock without a release.** `refundOnMismatch`, `expire` and `cancel` never create a lock: the seller gets the whole
amount back, as today.

**Last moment of the claim window.** `claim` is allowed up to and including `endsAt + claimGrace`; `releaseLocked` only
after it. A hold dated inside the cover period but claimed later than that gets nothing from either.

## Between Escrow and PolicyManager

```solidity
// PolicyManager, read by Escrow at release
function lockBpsOf(bytes32 key) external view returns (uint16)

// Escrow, callable by PolicyManager only: pays up to `amount` of the lock to the seller and keeps the rest held
function useLock(bytes32 key, address seller, uint256 amount) external returns (uint256 used)
```

## Buyer verdict: victim or scammer

A lifted hold means the seller has the rupees back, so the seller returns the payout. It does **not** show the buyer is
honest. Before any of the buyer's money goes back, there is a review. A scammer's money goes to the pools.

**Principles (proposals):**

- **Not proven means returned.** A freeze alone is not evidence.
- **No single key decides.** The recovery agent proposes a forfeit; the team owner confirms it. The model never decides.
- **A time limit.** No confirmation by the deadline means the buyer gets the money. Nobody's silence keeps it.
- **Nothing is paid out early.** While a review is open, the buyer's money stays in the contract.

### States

Use neutral names on-chain. The ledger is public and the buyer's wallet is visible, so no field or event should say
"scammer".

```solidity
enum Disposition { None, Pending, Returned, Forfeited }
```

| State       | Meaning | The buyer's money |
| ----------- | ------- | ----------------- |
| `None`      | No claim and no review | Released by `releaseLocked` when due |
| `Pending`   | Review open until `reviewDeadline` | Held |
| `Returned`  | Cleared, or not proven in time | Credited to the buyer |
| `Forfeited` | Fraud confirmed | Goes to the pools |

`Forfeited` is final. `Returned` stands unless a claim arrives later, which starts a fresh review.

### Opening a review

| Trigger | Who | When |
| ------- | --- | ---- |
| A claim on a policy with `lockBps > 0` that is not `Forfeited` | Automatic, inside `claim` | At the claim, even after an earlier review ended `Returned`. Automatic so a quick repayment can't pay the buyer before anyone looks. |
| Evidence of fraud with no claim | Recovery agent, `openReview(tradeId, evidenceHash)` | While the lock is held and `block.timestamp <= endsAt + claimGrace` |

`reviewDeadline = block.timestamp + reviewPeriod`. The owner sets `reviewPeriod` (proposal: 14 days; allow short values
for demos). A claim always starts a **fresh** review with a new deadline, whether one is open or already ended
`Returned`: a freeze is new evidence, and there must be time to look at it. `openReview` works once per trade, so it can't
be repeated to hold a buyer's money. After a `Forfeited` review the lock is already in the pools, so a later claim is paid
by the pools alone and opens nothing.

### Deciding

```
Pending ── proposeForfeit (recovery agent) ── confirmForfeit (owner, before the deadline) ──▶ Forfeited
Pending ── confirmReturn (owner, any time) ────────────────────────────────────────────────▶ Returned
Pending ── finalizeReview (anyone, after the deadline) ────────────────────────────────────▶ Returned
```

- `confirmForfeit` needs a proposal and `block.timestamp <= reviewDeadline`.
- A proposal that isn't confirmed in time lapses.
- Both the proposal and the opening carry an `evidenceHash`. The evidence itself stays off-chain.

### Where the money goes

The buyer's money is in up to two places: **unused lock** still in the contract, and **repayments** of the lock a claim
took.

| Case | `Pending` | `Returned` | `Forfeited` |
| ---- | --------- | ---------- | ----------- |
| Unused lock after a claim | Held | Credited to the buyer | To the pools |
| Lock on a trade with no claim | Held | Released as usual, once `endsAt + claimGrace` has passed | To the pools at once |
| Seller repays the buyer's portion | Held | Credited to the buyer | To the pools |
| Seller never repays; write-off | Nothing to move | Nothing to move | Nothing to move |

The seller's side never changes with the verdict: the seller owes the same amount and repays it the same way.

**When a verdict is reached**, everything already held moves at once. Later repayments follow the same verdict.

### Booking a forfeit into the pools

`receiveRepayment` lowers `receivable`, and this money was never paid by a pool, so using it would underflow. Add:

```solidity
// InsurancePool, PolicyManager only: money forfeited by a buyer. Raises balance; receivable is untouched.
function receiveForfeit(bytes32 policyKey, uint256 amount) external;   // require the USDC is already in the pool
event ForfeitReceived(bytes32 indexed key, uint256 amount);
```

Split it among the policy's pools by `shareBps`, with the rounding remainder to the last share. The shares stay stored
after `close`, so a closed policy can still be paid out this way.

### Paying the buyer: credit, then withdraw

Credit the buyer and let them withdraw, as insurers do with margins:

```solidity
mapping(address buyer => uint256) public buyerOwed;
function withdrawBuyer(address to) external;   // the buyer takes what is owed, to any wallet
```

A buyer wallet that can't receive USDC on Hedera (not associated with the token) must never make the seller's `claim`
or `repay` revert. `releaseLocked` may send directly, since only the buyer is affected if it fails.

### Functions

```solidity
function openReview(string tradeId, bytes32 evidenceHash) external;       // recovery agent
function proposeForfeit(string tradeId, bytes32 evidenceHash) external;   // recovery agent
function confirmForfeit(string tradeId) external;                         // owner
function confirmReturn(string tradeId) external;                          // owner
function finalizeReview(string tradeId) external;                         // anyone, after reviewDeadline
function withdrawBuyer(address to) external;                              // buyer
function setReviewPeriod(uint64 seconds_) external;                       // owner, above 0

function reviewOf(string tradeId) view returns (Disposition state, uint64 deadline, bytes32 proposedEvidence);
function heldOf(bytes32 key) view returns (uint256);                      // buyer's money waiting on a verdict

event ReviewOpened(bytes32 indexed key, bytes32 evidenceHash, uint64 deadline);
event ForfeitProposed(bytes32 indexed key, bytes32 evidenceHash);
event ReviewDecided(bytes32 indexed key, Disposition result, uint256 amount);
event BuyerCredited(bytes32 indexed key, address indexed buyer, uint256 amount);
event BuyerWithdrawn(address indexed buyer, address indexed to, uint256 amount);
```

### Contract size

`PolicyManager` is about 18.5 KB of the 24 KB limit. The lock and the review together may not fit. Consider a separate
`BuyerLock` contract that holds the buyer's money and the review state, callable only by `Escrow` and `PolicyManager`.

### Worked examples

10 USDC trade, 20% lock (2 USDC), and a ₹ hold worth 6 USDC. The claim takes 2 from the lock and 4 from the pool.

| What happens | Buyer ends with | Pool ends with | Seller |
| ------------ | --------------- | -------------- | ------ |
| Hold lifted, repaid, **Returned** | the 2 back | its 4 back | repays 6 |
| Hold lifted, repaid, **Forfeited** | nothing | its 4 back, plus 2 | repays 6 |
| Not lifted, written off, either verdict | nothing back | loses 4 | owes nothing |
| Claim of 1.5 only, **Returned** | 0.5 unused, plus 1.5 if repaid | unaffected | repays 1.5 |
| Claim of 1.5 only, **Forfeited** | nothing | 0.5, plus 1.5 if repaid | repays 1.5 |
| No claim, **Forfeited** | nothing | the 2 | not involved |

### Tests for the verdict

- A claim opens a review; a repayment during it is held, not credited.
- `confirmForfeit` fails without a proposal and after the deadline; only the owner can call it.
- `finalizeReview` fails before the deadline and gives `Returned` after it, even with a proposal waiting.
- Held money moves once on a verdict; a second decision reverts.
- Forfeited money raises pool `balance` and leaves `receivable` unchanged.
- A buyer wallet that can't receive USDC doesn't block `claim`, `repay` or a verdict.
- `openReview` stops `releaseLocked`; it fails once the lock is releasable or released, and a second time.
- A claim after a `Returned` review opens a new one; a claim during an open review gets a new deadline.
- A claim after a `Forfeited` review is paid by the pools alone.
- Repayment before the verdict and after it both end in the right place.
- At every step: USDC held equals locked plus held plus `buyerOwed`.

### Off-chain: what the agents and app do

1. The recovery agent collects evidence: bank or police papers, the pattern in the signed bank proof, past claims and
   fraud flags.
2. The buyer is told of the review and can upload proof of where the rupees came from.
3. The agent writes a recommendation with its reasons and posts only a hash.
4. A team member reads it and confirms or rejects. Only then does anyone call `proposeForfeit` and `confirmForfeit`.
5. Insurers flag the buyer for good only on `Forfeited`. **This changes today's behaviour**, where any paid claim makes
   every insurer refuse that buyer; a `Returned` buyer should be allowed back.

Evidence, names and verdict reasons never go on a topic or on-chain. Get legal advice before showing a verdict to anyone
but the parties.

## Reads and events the agents need

```solidity
function lockedOf(string tradeId) view returns (uint256 amount, uint64 releasableAt)   // amount is 0 once used or released
function buyerDebt(bytes32 key) view returns (uint256)   // taken from the buyer's lock and not yet repaid

event LockHeld(bytes32 indexed key, address indexed buyer, uint256 amount);
event LockUsed(bytes32 indexed key, address indexed seller, uint256 amount);
event LockReleased(bytes32 indexed key, address indexed buyer, uint256 amount);
event LockRepaid(bytes32 indexed key, address indexed buyer, uint256 amount);
```

## Tests worth having

- A claim smaller than the lock, equal to it, and larger than it.
- A claim paid entirely from the lock frees every pool's reservation.
- `releaseLocked` before and after `close`; never after a claim; never twice.
- A partial repayment goes to the buyer first; a write-off clears both kinds of debt.
- Two insurers with different `lockBps`: the higher one applies.
- `lockBps = 0`: every existing v2 test still passes.

## What the agents will change afterwards

- Insurers put `lockBps` in each offer, by risk group (proposal: safe 1000, balanced 2000, thin 3000).
- The topic message `Offer` carries `lockBps`.
- The seller agent shows the lock with its decision.
- The buyer agent calls `releaseLocked` once it is due, and `withdrawBuyer` when something is owed.
- The recovery agent calls `proposeForfeit` only after a team member's approval; insurers' bans follow the verdict.
- Insurers' pricing counts the lock: it is taken before pool money, so a pool's expected loss is lower.

The agent changes merge only after the new contracts are deployed: the deployed v2 would reject a quote signed with the
new `Offer`.

## To decide

- Is the claim grace (3 days) right for the lock? The buyer waits at least that long, even after 1 hour of cover.
- Should a buyer who loses lock to someone else's fraud get any other remedy? As written, a `Returned` buyer whose lock
  was taken and never repaid gets nothing back.
- Review period: 14 days? Who on the team confirms?
- Is "not proven means returned" the right default?
- Without a claim, `Returned` and `Forfeited` can't be revisited. Should later evidence reopen a `Returned` verdict while
  money is still unpaid?
