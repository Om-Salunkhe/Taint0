# Agents

Six agents in one process, on Hedera: three insurers that compete on every trade (Sentinel, Vanguard, Alpha), and the
buyer, seller and recovery agents. The design is the Claude Doc "Taint Zero: agent plan".

| Agent | Uses a model | What it does |
| --- | --- | --- |
| Buyer | No | Starts the buyer's bank proof (`pass_sbi`), checks the signed result, posts the trade request and the pass's hash; after the UPI payment, starts `upi_sent_sbi` and posts the payment match; calls `markPaymentStarted` only if the seller is still silent 5 minutes before the payment deadline; on a signed mismatch calls `refundOnMismatch` |
| Seller | No | Waits for the quote window, checks each menu's signature, picks a cover level by the seller's rule and the cheapest valid offers at it (split by largest share), posts the decision with the payment deadline, creates the policy and locks the USDC until then. Then `upi_received_sbi`: a match releases; on a signed mismatch it waits for the buyer's refund; no release by the deadline calls `expire`. If the bank holds the money: `hold_demo`, `claim`, and only then the hold record with the claim's transaction; `repay` once the hold is lifted |
| Sentinel, Vanguard, Alpha | GPT-6 Luna | Check the bank proof themselves, apply their limits, price each cover level with the shared formula, let the model choose which levels to offer and the fee for each inside a band, check every offer in code, sign one EIP-712 quote over the menu and post it with a reason and a hash of every step |
| Recovery | GPT-6 Luna | On a paid claim (its transaction checked on-chain): builds the evidence pack, posts its hash, drafts the seller's letter to the bank, tracks the 20-day deadline; on each reminder date asks the seller to re-check the hold, and when a re-check shows it lifted asks the seller's agent to repay |

## Cover levels

A policy covers 80%, 100% or 150% of the trade amount (`pricing.coverTiers`). Fees are always in basis points of the
trade amount. A claim pays the smaller of the amount the bank held and the cover, so no level ever pays more than the
seller lost.

| Level | Pays on a hold | Offered to (`tiersByGroup`) |
| --- | --- | --- |
| 80% | Up to 80% of the trade; the seller keeps the rest of the risk | Every covered group; Alpha's only level for group D |
| 100% | Up to the trade amount | Groups A–C |
| 150% | Up to 1.5 × the trade, only when the bank held more than the trade | Groups A and B |

Cover above 100% pays only for money held beyond the trade, and most of that is released later. So the extra layer's
expected loss is PD × (chance a hold goes beyond the trade) × (share of that extra never recovered). The starting
values are 0.6 × 0.25 = 15%. Each insurer learns the chance from its own claims.

**Seller's rule** (`config/agents.json` → `seller`):
1. Take the cheapest full 100% cover.
2. Upgrade to 150% when that costs at most 10 bps more (weighted).
3. Take 150% when nobody fills 100%.
4. Take 80% only when nothing else is fully covered.
5. Otherwise decline.

Starting rates at 20% pool use:

| Insurer and group | 80% | 100% | 150% |
| --- | --- | --- | --- |
| Sentinel, A | 0.32% | 0.38% | 0.45% |
| Vanguard, B | 0.83% | 0.99% | 1.12% |

## How an insurer quotes

1. **Wake.** A request appears on `taintzero-requests`.
2. **Verify.** It fetches the trade from the evidence service and re-checks every signature. The proof must be:
   - signed by the pinned attester,
   - for this trade,
   - passed and not expired,
   - matching the request's hash.
3. **Limits (code).**
   - The risk group must be one this insurer covers.
   - The insurer must not be paused.
   - The buyer must have no past claim and not be flagged.
   - Each cover level this insurer may offer the buyer's group is checked on its own:
     - room in the pool under the stop line and the per-trade limit;
     - a band that isn't wholly above the 10% cap;
     - a team member's approval when that level's cover is above the approval size.
   - A level that fails is closed; if every level is closed, the insurer refuses.
4. **Price (code).** For each open level m: PD × (LGD × min(m, 1) + excess loss × max(m − 1, 0)) + r_cap × U² × m + margin.
   - PD is learned per risk group from the insurer's own policies: (claims + 20 × PD_start) / (policies + 20).
   - The excess-hold chance is learned the same way from its claims where the bank held more than the trade.
5. **Judge (the model).**
   - Tools: `get_buyer_history`, `get_pool_state`, `get_scorecard`, plus:
     - `run_fraud_check` (Vanguard),
     - `read_rival_quotes` and `buy_fraud_check` (Alpha; the check is paid over x402).
   - Deadline: the quote window. Tool rounds are capped, and the last round allows no tools.
   - The answer is JSON: the levels to offer, each with a fee and largest share (or a refusal), and a reason.
6. **Check (code), per offer.**
   - A fraud check (Vanguard's own, or the one Alpha bought) that found the rented-mule pattern or a flagged buyer
     refuses the trade, whatever the model chose.
   - An offer for a level that isn't open is dropped.
   - The fee is clamped into that level's band and raised to the 0.1% floor; above the 10% cap the offer is dropped.
   - The share is cut to that level's pool limits.
   - If no offer survives, the insurer refuses.
7. **Sign and post** to `taintzero-quotes`: one signature over the whole menu, with each level's starting rate beside its
   fee.

Learning:
- A decision that names the insurer opens its policy share at the chosen level. Cover promised is that level's cover.
- A posted hold records a paid claim with the amount held, once the insurer has checked its claim transaction on-chain
  (a successful `PolicyManager.claim` for this trade) and the hold's signature, inside the policy period. Sentinel
  pauses; Vanguard flags the buyer.
- A policy that ends quietly closes; the first insurer named in the decision calls `PolicyManager.close`.

The model sees only signed numbers and the agent's own records, never a name, account number or text a user typed.

## Set up (Hedera testnet)

**The team's shared testnet is already set up:** the six agent accounts, the four topics (below) and contracts v2 are
live, and `.env.example` holds their IDs and addresses. Copy it to `.env`, add the six agent keys you get privately
from the team, and skip step 3. Never commit `.env`: this repo is public.

For a fresh environment of your own:

1. `bun install` at the repo root.
2. Copy `.env.example` to `.env`. Put a funded testnet operator account (portal.hedera.com) in `HEDERA_OPERATOR_ID` /
   `HEDERA_OPERATOR_KEY`.
3. Run `bun run setup:testnet`. It creates:
   - six ECDSA agent accounts, associated with USDC `0.0.429274`;
   - the four topics, writable only by the agents.

   It writes their IDs and keys to `.env`, and is safe to re-run.
4. Fund USDC from https://faucet.circle.com (Hedera Testnet), 10 per request:
   - each insurer's account (its pool until `InsurancePool` exists);
   - Alpha's account (it pays $0.01 per fraud check).
5. OpenAI: set `OPENAI_API_KEY`. `INSURER_MODEL` and `RECOVERY_MODEL` default to `gpt-6-luna`.
6. Start the other services:
   - `apps/evidence`: needs its Reclaim secret, `ATTESTER_PRIVATE_KEY` and `ATTESTER_ID_SALT`.
   - `apps/demo-bank`: on a public URL, with `DEMO_BANK_URL` set in the evidence service.
7. Set `ATTESTER_ADDRESS` here to the evidence service's signer (`GET /v1/attester`).

## Run

```bash
bun run start      # all agents, the API on API_PORT, Vanguard's x402 endpoint on FRAUD_PORT
bun run trade      # in another terminal: a guided trade (you sign in to your bank on the pages it prints)
bun run test       # offline: pricing, signatures, the model loop, the insurer and seller pipelines
bun run typecheck
```

## Contracts v3: the buyer lock

The agents follow [docs/CONTRACTS_V3.md](../../docs/CONTRACTS_V3.md). Each offer signs a `lockBps` set by code from the
buyer's risk group (`pricing.lockBpsByGroup`: safe 10%, balanced 20%, thin and mule 30%); the policy takes the highest.
The buyer's agent releases an unused lock once the cover period and claim grace end, and withdraws anything credited to
it (`BUYER_LOCK_ADDRESS`).

- **Prices count the lock.** It pays the first part of a claim, so the pool risks only the cover above it.
- **The buyer's review.** A claim opens one on BuyerLock. A team member can open one without a claim
  (`POST /reviews/:id/open`) or approve a forfeit (`POST /reviews/:id/forfeit`, `{ approvedBy, reason }`): the
  recovery agent proposes it with the evidence's hash, and the team owner confirms it with `BuyerLock.confirmForfeit`
  before the deadline. Past the deadline the agent closes it as returned. Reasons stay in the agents' store.
- **Cleared buyers come back.** Insurers refuse a buyer with a `Forfeited` trade, an open review, or a claim with no
  verdict; a buyer whose claim ended `Returned` may trade again, priced higher (`clearedClaimPdFactor`).

## Plan features

Added for [docs/PLAN.md](../../docs/PLAN.md):

- **Cover choice.** `POST /trades` takes an optional `coverPct` (80, 100 or 150). The seller's agent then insures at that
  level only, or declines. `POST /trades/:id/cover` `{ coverPct }` changes it before the decision.
- **Longer cover costs more.** Up to `durationBaseDays` (7) costs the formula's rate; longer cover is charged in
  proportion.
- **Premium from the sale.** If the seller's USDC doesn't also cover the highest premium, the sale is cut at the same
  rupee rate before the buyer's bank proof. `POST /trades` returns `amountInr`, `amountUsdc` and `reduced`: show these.
- **UPI QR code.** The seller gives their own UPI ID with each trade: `POST /trades` requires `sellerUpiId` (`name@bank`)
  and takes an optional `sellerUpiName`; `POST /matches/:id/trade` and `POST /offers` take both as optional. It is
  stored apart from the trade's workflow and is never posted to a topic, logged or listed: `GET /trades/:id` carries it
  only inside `upiUri`, the payment QR code's link, while the buyer still has to pay.
- **Matching.** `POST /listings` `{ amountInr, pricePaisePerUsdc }` → `{ listingId, verificationUrl }` (one bank proof);
  `GET /listings/:id`; `GET /matches?amountUsdc=&coverPct=&coverHours=` → up to three buyers with risk group and an
  indicative fee.

- **Matched buyers trade from their own wallet.** Listings need `buyerWallet`; `POST /matches/:listingId/trade`
  `{ amountUsdc, coverHours, coverPct? }` starts the trade at the buyer's price. The pass, the escrow and the lock use
  that wallet; calls only it can make (markPaymentStarted, refundOnMismatch, withdrawBuyer) are left to the buyer.
- **Paid auto-match and notifications.** A listed buyer pays `matching.feeUsd` over x402 at `POST /auto-match`
  `{ listingId }` on the x402 server (`FRAUD_PORT`), to `MATCHING_FEE_ACCOUNT`; the buyer agent can pay for its own
  wallet with `POST /listings/:id/auto-match`. Sellers put USDC on offer (`POST /offers`
  `{ amountUsdc, coverHours, coverPct }`), and the agent starts a trade with the best paid listing. The buyer is told
  at each step (`notifications` on the listing, and `notifyUrl`, https only).
- **The dispute letter is the seller's.** `GET /recovery/:id` and `GET /trades/:id` leave it out; `POST
  /recovery/:id/letter` `{ signedAt, signature }` returns it for a fresh signature of `letterMessage` (src/letter.ts) by the
  seller's wallet.

## API

It listens on `API_HOST` (local by default). To listen beyond this machine, set `API_TOKEN` (24 characters or more);
the API refuses to start without it. Every route except `GET /health` then needs `Authorization: Bearer <token>`.

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/config` | The order form's settings from `config/agents.json`: cover levels, `durationBaseDays`, quote window, the seller's rules, fee floor/cap, buyer lock by risk group, each insurer's terms, recovery timing, models, whether the seller's UPI ID is set. Contract values (cover length range, claim grace, pool caps) are not here: read them from the contracts |
| `GET` | `/accounts` | The buyer's and seller's Hedera account IDs, EVM addresses and HashScan links. Balances, debt and buyer-lock credit live on-chain |
| `POST` | `/trades` | `{ amountInr, amountUsdc, coverHours, buyerName?, coverPct? }` → `{ tradeId, verificationUrl, amountInr, amountUsdc, reduced }` (buyer's bank proof) |
| `GET` | `/trades` | `{ buyer, seller }`: every buyer and seller workflow |
| `GET` | `/trades/:id` | Buyer and seller state, the topic messages for the trade, recovery, trace hashes |
| `POST` | `/trades/:id/cover` | `{ coverPct }`: the cover level the seller's agent uses (before it decides, or before a requote) |
| `POST` | `/trades/:id/buyer-payment` | `{ utr? }` → buyer's payment proof page |
| `POST` | `/trades/:id/seller-payment` | `{ utr? }` → seller's payment proof page |
| `POST` | `/trades/:id/hold` | `{ utr }` → seller's Demo Bank hold proof page |
| `POST` | `/trades/:id/seller-approve` | Seller approves a trade above their approval size |
| `POST` | `/trades/:id/requote` | Seller re-decides with every still-valid quote (after an insurer approval) |
| `POST` | `/trades/:id/claim` | Retries the claim on a proven hold (after the contracts are set) |
| `POST` | `/trades/:id/repay` | Seller repays what the claim paid (any time after the claim) |
| `POST` | `/listings` | `{ amountInr, pricePaisePerUsdc }` → `{ listingId, verificationUrl }` (one bank proof) |
| `GET` | `/listings`, `/listings/:id` | Buy listings, newest first, without the private buyer ID |
| `GET` | `/matches` | `?amountUsdc=&coverPct=&coverHours=` → up to three listed buyers with risk group and starting fee |
| `GET` | `/agents` | Each insurer: settings, live pool, scorecard per risk group, recent quotes; x402 payments; approvals |
| `GET` | `/traces/:agent/:id` | An insurer's full step list for a trade (its hash is on the quote) |
| `POST` | `/approvals/:id` | `{ decision: "approve" \| "reject" }`; approving makes the insurer quote again |
| `GET` | `/recovery/:id` | Evidence pack, its hash, the drafted letter, deadline and reminders |
| `POST` | `/recovery/:id/recheck` | Starts a hold re-check (`hold_demo`, one Reclaim verification) → the seller's sign-in page; a lifted hold asks the seller to repay |
| `POST` | `/recovery/:id/repay` | Asks the seller's agent to repay again, after a lifted hold whose repayment failed |
| `POST` | `/recovery/:id/write-off` | `{ approvedBy }`: a team member approves the write-off |

## Contracts (v2): the interface the agents call

The agents call Taint Zero contracts v2 (`docs/CONTRACTS_V2.md` on the `contracts-v2` branch): PolicyManager, Escrow
and one InsurancePool per insurer, keyed by trade ID. Until their addresses are set in `.env`, every contract step logs
"waiting for contracts" and nothing is faked. The full ABI is in `src/chain.ts`; every transaction sends the fixed
gas limit from `config/agents.json` (`gasLimits`), because Hedera can't estimate gas for calls that move USDC.

- **Quote** (EIP-712, `src/quote.ts`): `Quote(string tradeId, address insurer, address seller, uint64 tradeMicroUsdc,
  uint64 tradePaise, uint64 expiresAt, Offer[] offers)` with `Offer(uint16 coverPct, uint32 feeBps, uint32 shareBps,
  uint32 startRateBps)`; domain `TaintZero Quote`, version `1`, chain 296, `verifyingContract` = PolicyManager.
  The seller and the rupee amount are signed, so nobody else can use a quote and `claim` can convert a hold's paise.
- **PolicyManager**
  - `createPolicy(tradeId, coverPct, coverDuration, Pick[] picks, PassAttestation pass, passSig)`: the cover length
    in seconds (1 hour to 90 days); the cover starts at release. The pass is the buyer's wallet pass, which only the seller it names can use.
  - `cancel(tradeId)` after the lock window, for a policy never locked: the fees go back to the seller.
  - `claim(tradeId, HoldAttestation, sig)` pays min(amount held, cover) by share, up to `endsAt + claimGrace`.
  - `close(tradeId)` after `endsAt + claimGrace`; `repay(amount)`; `writeOff(tradeId, evidenceHash)` proposes, and the
    team owner confirms with `confirmWriteOff`.
  - `withdrawMargin(to)`: an insurer takes the margins credited to it at release.
  - Reads: `getPolicy`, `claimGrace`, `minCoverDuration`, `maxCoverDuration`, `debtOf`, `marginOwed`.
- **Escrow**: `lock(tradeId, buyer, amount, deadline)` with exactly the policy's buyer and amount, within the lock
  window; `markPaymentStarted`; `release`; `refundOnMismatch` (buyer only; a `payment_match` signed with `pass = false`);
  `expire`.
- **InsurancePool**: `getPoolMetrics() → (balance, reserved)`.
- **Who calls what**
  - Seller: `createPolicy` (approving PolicyManager for the fees), then `lock` to the pass's wallet with the
    decision's `payBy` (approving Escrow for the trade amount); `cancel` if the lock failed; `release`; `expire` after the deadline, once more after the `markPaymentStarted` extension if the first
    is refused; `claim` within the on-chain cover period; `repay`.
  - Buyer: starts `pass_sbi` with its wallet and the seller's; `markPaymentStarted` when the seller is silent; `release`
    or `refundOnMismatch`.
  - Insurers: sign quotes naming the seller's wallet; the sweep reads each policy and, after the claim grace, the
    first insurer the decision names calls `close`. Each sweep also calls `withdrawMargin` when margins are owed. Recovery: `writeOff`, after a team member's approval.
  - Insurers and recovery read a claim's transaction and receipt to check it is a successful `claim` for the trade.
- **Attestations** use the evidence service's domain, as `GET /v1/attester` serves it (`verifyingContract` = the
  verifier).

## Topics (version 1, under 1 KB, hashes and numbers only)

The shared testnet topics, created 2026-12-05. Only the six agents can post (submit key: any 1 of their 6 keys);
the team's deployer account `0.0.11701457` is the admin.

| Topic | ID | `.env` |
| --- | --- | --- |
| `taintzero-requests` | [`0.0.11742929`](https://hashscan.io/testnet/topic/0.0.11742929) | `TOPIC_REQUESTS` |
| `taintzero-quotes` | [`0.0.11742931`](https://hashscan.io/testnet/topic/0.0.11742931) | `TOPIC_QUOTES` |
| `taintzero-decisions` | [`0.0.11742934`](https://hashscan.io/testnet/topic/0.0.11742934) | `TOPIC_DECISIONS` |
| `taintzero-evidence` | [`0.0.11742937`](https://hashscan.io/testnet/topic/0.0.11742937) | `TOPIC_EVIDENCE` |

`taintzero-requests` (buyer), `taintzero-quotes` (insurers), `taintzero-decisions` (seller, with the payment
deadline `payBy`), `taintzero-evidence` (buyer: pass, payment; seller: payment, hold with its `claimTx`; recovery:
the evidence pack). Schemas: `src/messages.ts`, importable as `@taintzero/agents/types`. The persistent buyer ID
never goes on a topic.

## Timing

The quote window is 30 s from the request's consensus time (`config/agents.json`). That is longer than the 15 s in
the plan, because a message takes about 3–5 s to reach consensus and the mirror node adds a few more. Insurers keep
8 s back for their own quote to land. The seller waits 10 s after the window for the mirror node.

The buyer has 30 minutes to pay after the decision (`escrow.paymentWindowMinutes`). If the seller hasn't proven the
payment 5 minutes before that, the buyer's agent calls `markPaymentStarted`, which Escrow extends by 15 minutes.
