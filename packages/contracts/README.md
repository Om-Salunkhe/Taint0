# Taint Zero contracts (v2)

Solidity contracts for Taint Zero on Hedera (testnet, chain 296), built to the Dec 4 work plan with the review fixes.
Three competing insurers (Sentinel, Vanguard, Alpha) share each policy, and each insurer has its own pool.

| Contract | Role | Size |
| --- | --- | --- |
| `AttestationVerifier.sol` | Checks the evidence service's signed wallet passes, payment matches (passed or failed) and holds; one use each | 6.8 KB |
| `InsurancePool.sol` | One per insurer: team capital, limits (max total, max per trade, stop line), reservations, payouts, receivable | 4.2 KB |
| `PolicyManager.sol` | Quotes (`Offer[]` menus), picks by share, held fees, margins to withdraw, claims (min of held and cover), per-policy seller debt, repay, two-step write-off | 18.1 KB |
| `Escrow.sol` | `lock` (exactly the policy's amount and buyer), `markPaymentStarted`, `release`, `refundOnMismatch` (buyer only), `expire` | 5.5 KB |
| `HederaTokenAssociation.sol` | `associateUsdc()` on every contract that holds USDC, through the HTS system contract `0x167` | — |

- **For the agents:** the interface, every rule and the error codes are in
  **[docs/CONTRACTS_V2.md](../../docs/CONTRACTS_V2.md)**.
- **To deploy:** follow [DEPLOY.md](DEPLOY.md).
- **v1:** v1 (one shared pool, one insurer per trade) is still live on testnet until the redeploy. Its addresses and
  ABIs are kept in `deployments/v1/`.

## The flow

```
seller ── createPolicy(picks from Sentinel/Vanguard/Alpha, wallet pass naming this seller) ──▶ PolicyManager: pools reserve, fees held
seller ── lock(exact amount, pass's buyer) ──▶ Escrow
buyer pays INR by UPI; evidence service signs payment_match
buyer/seller ── release(payment) ──▶ USDC → buyer; cover period starts; margins credited (insurers withdrawMargin), rest → pools
   ├─ refundOnMismatch(failed match, buyer only) / expire / cancel (never locked) ──▶ USDC and fees back to the seller
   ├─ claim(HoldAttestation) ──▶ pools pay min(held, cover) by share → seller's debt for that policy
   │     └─ repay(amount) ──▶ oldest policy first, its pools pro rata   │   writeOff (recovery) + confirmWriteOff (team): that policy only
   └─ close (after cover + claim grace, no claim) ──▶ reservations freed
```

## Review fixes built in

| Problem in the plan draft | v2 |
| --- | --- |
| `tradePaise` was unsigned, so the seller could inflate claim payouts | `tradePaise` (and `seller`) are signed in every quote and must match across insurers |
| Margins were paid out at `createPolicy` but promised back on `expire` | Fees are held by PolicyManager until `release`; every cancellation path refunds them in full |
| `lock` only checked "a policy exists" | `lock` must use exactly the policy's trade amount and the pass's buyer wallet |
| A policy never locked reserved cover forever | Anyone may `cancel` after the 30-minute lock window |
| `endTime` was fixed before payment | The cover period starts at `release` (`coverDuration` seconds) |
| Same-day holds failed the period check | Hold dates compare by IST day |
| Om's review 1: a seller could refund with a stale failed match | `refundOnMismatch` is buyer-only; the seller waits for `expire` |
| Om's review 2: anyone holding the pass could use it first | The pass names `sellerWallet`; only that seller can use it |
| Om's review 3: one unassociated insurer wallet blocked `release` | Margins are credited; insurers `withdrawMargin` |
| Om's review 4: a pool change stranded repayments | A pool with reservations or receivables can't be swapped out |
| Om's review 5: one write-off cleared another policy's debt | Debt is tracked per policy and share |
| No on-chain premium cap | Each offer's `feeBps` must be 10–1000 (0.1%–10%) |
| Quotes not bound to a seller | `seller` in the quote; another caller gets `WrongSeller` |

## Run

```powershell
npm install --workspaces=false
npm test            # 72 tests: every check above, the money flows, the review fixes
npm run typecheck
```

`--workspaces=false` is needed because the repo root is a Bun workspace.

The tests read the evidence service's EIP-712 types straight from `apps/evidence/src/attester.ts`, so they fail if the
two drift apart. They sign quotes with nested `Offer[]` exactly as an insurer agent's `signTypedData` does.
