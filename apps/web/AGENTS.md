# Web app: instructions for coding agents

Read the [root AGENTS.md](../../AGENTS.md) first. The short version: **the UI is not the source of truth.** The
contracts hold the money, the evidence service proves bank facts, and the agents price, match and settle. This app
shows their state and sends the user's choices to them. It never decides a price, a status or a payout.

## How the app works today

Next.js 15 (App Router), React 19, TanStack Query, react-hook-form + zod, Tailwind 4, framer-motion. Wallet
connection uses Reown AppKit + wagmi + viem on Hedera testnet (chain 296).

```
page (src/app/(app)/*)  →  view component (src/components/*)  →  query hook (src/lib/queries/*)
                                                                        │ fetch('/api/...')
                                                                        ▼
                                                    route handler (src/app/api/*/route.ts)
                                                                        │ today: reads/mutates src/lib/mock/data.ts
                                                                        ▼ later: calls agents / evidence / chain
```

- **Components never fetch directly.** They call a hook in `src/lib/queries/`. Hooks call only this app's own
  `/api/*` routes. Keep it that way: the route handlers are the seam where mocks get swapped for real services.
- **Route handlers are a backend-for-frontend.** They are the only place that will hold `AGENTS_API_TOKEN` and talk
  to the agents API. The agents API must never be called from the browser.
- **Mock data** lives in `src/lib/mock/data.ts` and is mutated in memory (lost on restart). It is a stand-in, not a
  spec: when it disagrees with the agents or contracts, the mock is wrong.
- **Config-driven forms.** The order form (`/new`) reads everything from `GET /api/trade-config`
  (`TradeBuilderConfig`): tokens, cover windows, pricing, limits, defaults. `src/lib/pricing/cover.ts` only does
  arithmetic on that config to show *indicative* figures; the real price is the insurers' signed quote.
- **Shared types** for every API response are in `packages/types` (`@taintzero/types`).

### Routes

| Page | View | Hook(s) | API route (mock today) |
| --- | --- | --- | --- |
| `/` (marketing) | `components/marketing/*` | `useMarketOverview`, `useLiveDecisionFeed`, `useFirmOverview` | `/api/agents`, `/api/firm` |
| `/new` | `trade/create/CreateTradeView` (+ `BuyOrderFields`, `SellOrderFields`, `useOrderQuote`) | `useTradeBuilderConfig`, `useCreateTrade`, `useAccountState` | `/api/trade-config`, `/api/trades` POST, `/api/account` |
| `/trades` | `trade/TradesHubView` | `useTradesList` | `/api/trades` GET |
| `/trades/[id]` | `trade/detail/TradeRoomView` and its steps | `useTradeDetail`, `useTradeAction` | `/api/trades?id=`, `/api/trades` PATCH |
| `/agents`, `/agents/info` | `market/*` | `useAgentsDashboard`, `useAgentAction`, `useMarketOverview` | `/api/agents` |
| `/pool` | `pool/PoolView`, `PoolDepositCard` | `usePoolOverview`, `usePoolAction` | `/api/pool` |

Trade room steps (`components/trade/detail/`): `MatchedBuyersStep` → `BankCheckStep` → `QuoteOutcomeStep` →
`EscrowSettlementStep` (UPI link + QR from `lib/upi.ts`), driven by `trade.status`.

## Integrating the real services

Do it route by route. For each one: keep the hook and the response type the components use, replace the body of the
route handler with a call to the owning service, and map the service's response into the UI type in a small adapter
(e.g. `src/lib/adapters/agents.ts`). Delete the matching mock exports once nothing reads them.

### 1. Configuration

Add to `src/env.js` (server section, validated with zod) and `.env.example`:

- `AGENTS_API_URL` (default `http://127.0.0.1:4200`) and `AGENTS_API_TOKEN` (server-only; required when the agents
  API is not local). Send it as `Authorization: Bearer <token>`.
- `EVIDENCE_URL` only if a route calls the evidence service directly (usually not needed: the agents start proofs).
- Contract addresses: read them from `packages/contracts/deployments/hedera-testnet.json` and the ABIs from
  `deployments/abi/`. Don't paste addresses into components.

Agents API errors look like `{ error: { code, message? } }`; the mock routes return `{ error: string }`. Normalise in
the adapter so `readApiError` keeps working, and map `409 CONFLICT` to "not possible in this state" rather than a
crash.

### 2. Mapping: mock route → real source

Full agents API reference: [apps/agents/README.md#api](../agents/README.md#api). Contract interface:
[docs/CONTRACTS_V2.md](../../docs/CONTRACTS_V2.md). Evidence API: [apps/evidence/AGENTS.md](../evidence/AGENTS.md).

| UI action / data | Today (mock) | Real source |
| --- | --- | --- |
| Create trade | `POST /api/trades` builds a `TradeRecord` | Agents `POST /trades` `{ amountInr, amountUsdc, coverHours, buyerName?, coverPct? }` → `{ tradeId, verificationUrl }`. Open `verificationUrl` for the buyer's bank proof |
| Trade list | `GET /api/trades` | Agents `GET /trades` → `{ buyer, seller }` workflows |
| Trade detail | `GET /api/trades?id=` | Agents `GET /trades/:id`: buyer/seller state, request, quotes, decision, evidence, recovery, `upiUri`, HashScan links. Poll it (React Query `refetchInterval`) while a step is in progress |
| Matched buyers | `MOCK_MATCHED_BUYERS` filter | Agents `GET /matches?amountUsdc&coverPct&coverHours`; buyers list with `POST /listings` |
| `submit_passport` | Picks a mock proof, runs `evaluateFirmUnderwriting` | Not a UI action: the buyer's `pass_sbi` proof is started by `POST /trades`; insurers quote on their own once it lands. Show the quotes from trade detail |
| `buy_cover` | Creates a mock policy | Seller agent decides by its rule and calls `createPolicy` + `lock`. The UI may set the level first with `POST /trades/:id/cover` `{ coverPct }`, approve with `POST /trades/:id/seller-approve`, or `POST /trades/:id/requote` |
| `simulate_upi` | Sets `upiPaid` | Buyer: `POST /trades/:id/buyer-payment` `{ utr? }`; seller: `POST /trades/:id/seller-payment` `{ utr? }`. Each returns a proof page to open. The QR comes from `upiUri` in trade detail |
| `release_escrow` | Sets `Settled` | Agents call `Escrow.release` after the payment match. The UI only shows it (status + transaction link) |
| `file_claim` | Creates a paid claim | `POST /trades/:id/hold` `{ utr }` → seller's hold proof page; the seller agent claims on-chain. `POST /trades/:id/claim` retries |
| Recovery, repay | Mock decision text | `GET /recovery/:id`, `POST /recovery/:id/recheck`, `POST /trades/:id/repay`, `POST /recovery/:id/write-off` |
| Insurers dashboard | `MOCK_UNDERWRITERS` etc. | Agents `GET /agents`: per-insurer settings, live pool, scorecard, recent quotes, x402 payments, approvals, topics. Traces: `GET /traces/:agent/:id`. Approvals: `POST /approvals/:id` |
| Order form config | `TRADE_BUILDER_CONFIG` | Needs a new agents endpoint (e.g. `GET /config`) serving cover levels, `durationBaseDays`, limits and the current rate from `config/agents.json` and contract settings. Add it there; don't hardcode it here |
| Pool overview | `MOCK_POOL` | Agents `GET /agents` (`pool.balanceUsdc`, `promisedUsdc`) or `InsurancePool.getPoolMetrics()` / `limits()` read with wagmi. Show the three pools combined (PLAN §7) |
| Pool deposit/withdraw | Mock stake | **Not possible yet**: `InsurancePool.deposit/withdraw` are `onlyOwner`. Staking is build step 4 in `docs/PLAN.md`. Until then, show the pool read-only and disable deposits with a "coming soon" note |

### 3. Wallet and on-chain reads

- `WalletProvider` and `lib/wallet/config.ts` set up AppKit on `hederaTestnet`. Use wagmi's `useAccount` for the
  connected address and `useReadContract` for reads (`getPoolMetrics`, `getPolicy`, `debtOf`, `marginOwed`).
- Writes the user signs themselves (when they exist) go through wagmi `useWriteContract` with the deployed ABI. Hedera
  can't estimate gas for USDC-moving calls: pass the fixed limits from `apps/agents/config/agents.json` (`gasLimits`).
- Today the agents hold the seller and buyer keys and send every transaction. Don't add a UI write path that
  duplicates an agent's step.
- Link every transaction, account and topic to HashScan; the agents API already returns those links.

## Known gaps between the UI and the backend

The backend wins each of these. Change the UI (and `packages/types`) to match when integrating.

| UI concept | Backend reality |
| --- | --- |
| Cover windows `10m` / `30d` / `90d` | Agents take `coverHours`; contracts allow 1 hour to 90 days (`minCoverDuration`/`maxCoverDuration`). `10m` is below the on-chain minimum. Price grows past `durationBaseDays` (7) |
| Seller picks an underwriter (`sentinel`/`vanguard`/`alpha`) | Insurers compete on every trade; the seller picks a **cover level** (80/100/150%, `coverPct`) and the seller agent takes the cheapest valid offers, possibly split across insurers |
| `premiumSource` deduct vs separate | Not in the agents API or contracts yet. Fees are paid in USDC to PolicyManager at `createPolicy` |
| `buyerLockPct` per underwriter | Proposal only (`docs/BUYER_LOCK_INTERFACE.md`); not deployed |
| Indicative per-token `rateInr` (`tokens[]`, `upcomingTokens[]`) and `coverWindowPremiumPct` | Real fees come from signed quotes (bps of the trade). Show indicative numbers clearly labelled, and the signed quote once it exists |
| `UnderwriterAgentKey` `treasury`/`actuary`/`recovery` (`lib/agents/models.ts`), `/api/firm` | The earlier one-firm design. Real agents are `sentinel`, `vanguard`, `alpha` + buyer, seller, recovery |
| `TradeStatus` strings | Derive from the agents' buyer/seller `phase` in an adapter; don't invent states the agents don't have |
| Pool APY and LP positions | No staking contract yet; don't show a promised return (PLAN §7: "Don't promise a return") |

## Rules for changing this app

1. **No business numbers in components.** Fees, limits, rates, cover levels and copy that depends on them come from
   an API response. `lib/pricing/cover.ts` must stay pure arithmetic over served config.
2. **No simulated success once a route is real.** If the agents return `ContractsNotReady` or an error, show it.
3. **Server-only secrets.** `AGENTS_API_TOKEN` and anything without `NEXT_PUBLIC_` stays in route handlers. Only
   `NEXT_PUBLIC_PROJECT_ID` (Reown) is public.
4. **Privacy.** Never display or log a buyer ID, account number or full UPI ID from another party. Matched buyers are
   shown masked, as the agents serve them.
5. **Types first.** Change `packages/types` when a response shape changes, then fix the compile errors; don't cast
   around them.
6. **Keep the seam.** Components → hooks → `/api/*` → service. Don't call `fetch` from components or call external
   services from hooks.

## Run and verify

```bash
cp apps/web/.env.example apps/web/.env      # set NEXT_PUBLIC_PROJECT_ID (Reown project ID)
bun run dev:web                             # http://localhost:3000
cd apps/web && node_modules/.bin/tsc --noEmit   # TS 5; not the root tsc (TS 7)
bun run build:web                           # must pass before a push
```

For an integrated run, also start `bun run dev:evidence`, `bun run dev:demo-bank` and `bun run dev:agents`, each with
its own `.env` (see their READMEs).
