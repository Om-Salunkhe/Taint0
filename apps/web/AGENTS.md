# Web app: instructions for coding agents

Read the [root AGENTS.md](../../AGENTS.md) first. The short version: **the UI is not the source of truth.** The
contracts hold the money, the evidence service proves bank facts, and the agents price, match and settle. This app
shows their state and sends the user's choices to them. It never decides a price, a status or a payout.

There is no mock data. Every page reads the agents API or the contracts; when a service is down the page says so.

## How the app works

Next.js 15 (App Router), React 19, TanStack Query, react-hook-form + zod, Tailwind 4, framer-motion, viem. Wallet
connection uses Reown AppKit + wagmi on Hedera testnet (chain 296).

```
page (src/app/(app)/*) → view (src/components/*) → hook (src/lib/queries/*) → fetch('/api/...')
                                                                                   │
                                     route handler (src/app/api/*/route.ts) ◀──────┘
                                       │                        │
                     src/server/agents.ts             src/server/contracts.ts
                     agents HTTP API (:4200)          Hedera JSON-RPC (viem) + mirror node
                     bearer AGENTS_API_TOKEN          addresses/ABIs from packages/contracts/deployments
```

- **Components never fetch.** They call a hook in `src/lib/queries/`; hooks call only this app's `/api/*` routes.
- **Route handlers are the backend-for-frontend.** Only they hold `AGENTS_API_TOKEN` and talk to the agents or the
  chain. `src/server/*` must never be imported by a client component.
- **Each fact comes from its owner** (root AGENTS.md table):
  - agents API: trades, quotes, decisions, phases, listings, matches, approvals, scorecards, fees earned, claims paid,
    and the settings in `config/agents.json` (`GET /config`);
  - contracts, read in `src/server/contracts.ts`: pool balance and promised cover (`getPoolMetrics`), pool caps and
    stop line (`limits`), cover length range and claim grace (PolicyManager), the seller's debt (`debtOf`), the
    buyer-lock credit (`buyerOwed`); USDC balances from the mirror node.
- **Adapters at the boundary.** `src/lib/adapters/agents.ts` (insurer console) and `src/lib/adapters/trades.ts`
  (trade list and detail) turn the agents' raw shapes into the `@taintzero/types` the components use. They add no
  values: status, stage, who acts next and the allowed actions are derived from the agents' phases with the same
  checks the agents apply.
- **Static prose stays here.** How-it-works steps and explanations are copy; numbers inside them (fees, limits,
  windows) come from an API response.

### Routes

| Page | View | Hooks | API route → source |
| --- | --- | --- | --- |
| `/` | `components/marketing/*` | `useAgentsDashboard`, `useMarketOverview` | `/api/agents` → agents `GET /agents` |
| `/new` | `trade/create/CreateTradeView` (`SellOrderForm`, `BuyListingForm`) | `useTradeConfig`, `useCreateTrade`, `useAgentAccounts`, `useMatches`, `useCreateListing` | `/api/trade-config`, `/api/trades` POST, `/api/account`, `/api/matches`, `/api/listings` |
| `/trades` | `trade/TradesHubView` (+ `ListingsPanel`) | `useTradesList`, `useAgentAccounts`, `useListings` | `/api/trades` GET, `/api/account`, `/api/listings` |
| `/trades/[id]` | `trade/detail/TradeRoomView` (`TradeSteps`, `TradeSidebar`) | `useTradeDetail` (polls 3 s while busy), `useTradeAction`, `useTradeConfig` | `/api/trades/[id]` GET/POST |
| `/agents` | `market/AgentsArenaView` | `useAgentsDashboard`, `useApprovalDecision` | `/api/agents` GET/POST |
| `/agents/info` | `market/AgentInfoView` | `useAgentsDashboard`, `useTradeConfig` | `/api/agents`, `/api/trade-config` |
| `/pool` | `pool/PoolView` | `usePoolOverview` | `/api/pool` |

| API route | Composes |
| --- | --- |
| `GET /api/trade-config` | agents `GET /config` + PolicyManager `min/maxCoverDuration`, `claimGrace` + each pool's `limits()` + deployment addresses |
| `GET /api/account` | agents `GET /accounts` (IDs, EVM addresses) + mirror-node USDC balances + `debtOf` + `buyerOwed` |
| `GET /api/pool` | pool contracts (`getPoolMetrics`, `limits`) + agents `GET /agents` for names, fees and claims. **Works with the agents down**: agent-only numbers are `null` |
| `GET/POST /api/trades` | agents `GET /trades` / `POST /trades` (zod-checked) |
| `GET/POST /api/trades/[id]` | agents `GET /trades/:id`; POST takes `{ action, ... }` and calls the matching agents route (`cover`, `seller-approve`, `requote`, `buyer-payment`, `seller-payment`, `hold`, `claim`, `repay`, `recovery/:id/recheck`, `recovery/:id/write-off`). Returns `{ trade, verificationUrl? }`; the UI opens the proof page |
| `GET/POST /api/listings`, `GET /api/matches` | agents `/listings`, `/matches` |
| `GET/POST /api/agents` | agents `GET /agents`, `POST /approvals/:id` |

Errors: `src/server/agents.ts` maps the agents' `{ error: { code, message } }` to `{ error, code }` with a readable
message. 409 is "not possible right now", a refused token is 502, an unreachable service is 503
`AGENTS_UNAVAILABLE`. A chain read that fails becomes `{ value: null, error }` (`settle()`), never a default.

### The trade room

One view, one card per stage, each showing only the actions `trade.actions[role]` allows: bank check → quotes and
cover (`set_cover`, `approve_cover`, `requote`) → escrow and UPI (QR from the agents' `upiUri`; `buyer_payment`,
`seller_payment` with an optional 12-digit UTR) → cover period (`report_hold`, `retry_claim`) → recovery (letter,
`recheck_hold`, `repay`, `write_off` with the approver's name) → timeline. The sidebar lists contract transactions,
topic links and proof/trace hashes, all as the agents return them.

The **role toggle** (seller/buyer, `lib/stores/role.ts`) is only a view setting: the agents hold both parties' keys
today, so either view can act.

## Configuration

`src/env.js` (server, zod-validated) and `.env.example`:

- `AGENTS_API_URL` (default `http://127.0.0.1:4200`), `AGENTS_API_TOKEN` (needed when the agents API is not local).
- `HEDERA_JSON_RPC_URL` (default `https://testnet.hashio.io/api`), `HEDERA_MIRROR_URL` (default testnet mirror).
- `NEXT_PUBLIC_PROJECT_ID` (Reown) is the only public variable.

Contract addresses and ABIs come from `@taintzero/contracts/deployments` (`hedera-testnet.json`, `abi/*.json`), the
files the deploy script writes. A redeploy updates them; never paste an address into the app.

## Known gaps between the UI and the backend

The backend wins each of these.

| Gap | Where it stands |
| --- | --- |
| Pool deposits / staking | `InsurancePool.deposit/withdraw` are `onlyOwner`; staking is PLAN build step 4. `/pool` is read-only and says "not available yet". No APY is shown |
| Matched buyers | `GET /matches` is informational: `POST /trades` takes no `listingId`, so a match can't be turned into a trade from the UI yet |
| One buyer, one seller | The agents hold one buyer and one seller key; there is no per-user account. The role toggle only changes the view |
| Pool per-trade cap vs agents' limit | Pools' `maxPerTrade` is 100 USDC on-chain while `perTradeLimitInr` in `agents.json` is ₹2–3 L; bigger trades are refused by the contract. The form shows both |
| Buyer-lock forfeit | BuyerLock is deployed (v3) and the quotes carry `lockBps`, but the recovery agent never calls `openReview`/`proposeForfeit`, so the forfeit path can't run yet |
| Policy state on-chain | The trade room shows policy state from the agents' workflow; it doesn't read `PolicyManager.getPolicy` itself |
| Write-off confirmation | The UI approves a write-off (agents propose it on PolicyManager); the contract owner confirms it outside the app |

## Rules for changing this app

1. **No business numbers in components.** Fees, limits, rates and cover levels come from an API response. Prose is
   fine.
2. **Never fake a step.** If the agents return `ContractsNotReady`, an error or 503, show it.
3. **Read contract facts from the contracts** (`src/server/contracts.ts`), agent facts from the agents. Don't add a
   field to the agents API that only repeats a chain read.
4. **Server-only secrets.** Nothing without `NEXT_PUBLIC_` reaches the browser.
5. **Privacy.** Never show or log a buyer ID, account number or full UPI ID. The agents strip `buyerId` from listings;
   the trade room shows only the last four digits of a UTR.
6. **Types first.** Change `packages/types` with the adapter and the agents route in the same commit.
7. **Keep the seam.** Components → hooks → `/api/*` → `src/server/*`.

## Run and verify

```bash
cp apps/web/.env.example apps/web/.env          # set NEXT_PUBLIC_PROJECT_ID
bun run dev:agents                              # needs apps/agents/.env (incl. OPENAI_API_KEY)
bun run dev:evidence && bun run dev:demo-bank   # bank proofs; DEMO_BANK_URL must be a public URL for Reclaim
bun run dev:web                                 # http://localhost:3000
cd apps/web && node_modules/.bin/tsc --noEmit   # TS 5; not the root tsc (TS 7)
bun run build:web                               # must pass before a push
```

Without the agents running, `/pool` still shows live pool balances and caps; trade pages show "not available".

To exercise the full trade flow offline, run the agents' real `apiServer`, `Buyer`, `Seller`, `Recovery` and `Matcher`
on an in-memory store with the test helpers in `apps/agents/test/helpers.ts` (`evidenceStub`-style proofs signed by
the evidence attester, `fakeChain()`, a publish function that saves to the store, one insurer signing quotes with
`signQuote`), as `apps/agents/test/flows.test.ts` does, and point `AGENTS_API_URL` at it.
