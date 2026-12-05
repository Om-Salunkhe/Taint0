# Buyer lock: proposed contract interface

A proposal for the contract changes in [PLAN.md](PLAN.md), sections 3 and 5. Nothing here is built or agreed. The
agents make no lock calls until the contracts exist: they never pretend a contract step happened.

## What changes

| Where                | Change |
| -------------------- | ------ |
| `Offer`              | Add `uint16 lockBps`: `Offer(uint16 coverPct,uint32 feeBps,uint32 shareBps,uint32 startRateBps,uint16 lockBps)`. It is signed, so the `Quote` type hash changes. |
| `PolicyManager`      | `maxLockBps` set by the owner (proposal: 3000). `createPolicy` refuses an offer above it and stores the **highest** `lockBps` among the picks on the policy. |
| `Escrow.release`     | Sends the buyer `amount − amount × lockBps / 10000` and keeps the rest. |
| `PolicyManager.claim` | Takes `min(payout, locked)` from Escrow first and sends it to the seller; the pools pay the remainder by share. The payout stays `min(amount held, cover)`. |
| Unused lock          | After a claim, whatever is left goes back to the buyer at once. |
| `Escrow.releaseLocked(string tradeId)` | Anyone may call it once `block.timestamp > endsAt + claimGrace` and there is no claim. Sends the lock to the buyer. |
| `repay`              | For each claimed policy, repays the buyer's taken lock first, then the pools. |
| `writeOff`           | The buyer's taken lock is lost along with the pools' share. |
| Off switch           | `lockBps = 0` behaves exactly as v2 does today. |

## Reads and events the agents need

```solidity
function lockedOf(string tradeId) view returns (uint256 amount, uint64 releasableAt)
function buyerDebt(bytes32 key) view returns (uint256)   // taken from the buyer's lock and not yet repaid

event LockHeld(bytes32 indexed key, address indexed buyer, uint256 amount);
event LockUsed(bytes32 indexed key, address indexed seller, uint256 amount);
event LockReleased(bytes32 indexed key, address indexed buyer, uint256 amount);
```

## What the agents will change afterwards

- Insurers put `lockBps` in each offer, by risk group (proposal: safe 1000, balanced 2000, thin 3000).
- The topic message `Offer` carries `lockBps`.
- The seller agent shows the lock with its decision.
- The buyer agent calls `releaseLocked` once it is due.

## To decide

- Is the claim grace (3 days) right for the lock? The buyer waits at least that long, even after 1 hour of cover.
- Should a buyer who loses lock to someone else's fraud get any other remedy?
