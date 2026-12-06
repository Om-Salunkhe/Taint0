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
- **Each fact comes from its owner** (root AGENTS.md table). A trade is the one thing with two owners: the agents run
  its workflow and the contracts hold its money, so its routes read both and take each field from its owner:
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
| `/` | `components/marketing/*` | none: the landing page is static and never calls the backend | Insurer names and settings are read from `apps/agents/config/agents.json` at build time (`lib/marketing/landing.ts`) |
| `/new` | `trade/create/CreateTradeView` (`useSellOrder`, `useBuyListing`) | `useTradeConfig`, `useCreateTrade`, `useAgentAccounts`, `useAgentsDashboard`, `useMatches` (debounced), `useCreateListing`, `useListings` | `/api/trade-config`, `POST /api/trades`, `/api/accounts`, `/api/agents`, `/api/matches`, `/api/listings` |
| `/trades` | `trade/TradesHubView` (+ `ListingsPanel`) | `useTradesList`, `useAgentAccounts`, `useListings` | `GET /api/trades`, `/api/accounts`, `/api/listings` |
| `/trades/[id]` | `trade/detail/TradeRoomView` (`TradeHeader`, `TradeProgress`, `AgentsRail`, `TradeSteps` in `StepCard`s, `PaymentPanel`, `SidebarGroups`; view helpers in `tradeView.ts`) | `useTradeDetail` (polls 3 s while busy), `useTradeAction`, `useTradeConfig` | `GET /api/trades/{id}`, `POST /api/trades/{id}/actions` |
| `/agents` | `market/AgentsArenaView` | `useAgentsDashboard({ live: true })` (5 s), `useApprovalDecision` | `GET /api/agents`, `PUT /api/approvals/{id}/decision` |
| `/agents/info` | `market/AgentInfoView` (the three insurers only) + `market/EnsIdentities` | static copy; only the ENS panel calls the backend (`useEnsIdentities` → `/api/ens`) | Insurer settings written into the view from `apps/agents/config/agents.json`; update both together |
| `/pool` | `pool/PoolView` | `usePoolOverview` | `GET /api/pools` |

| API route | Composes |
| --- | --- |
| `GET /api/trade-config` | agents `GET /config` (cached 60 s) + PolicyManager `min/maxCoverDuration`, `claimGrace` (cached 5 min) + each pool's `limits()` + deployment addresses. **Works with the agents down**: falls back to the bundled `agents.json` (`src/server/offlineConfig.ts`) with `agentsOnline: false`, so `/new` previews but can't submit |
| `GET /api/accounts` | agents `GET /accounts` (IDs, EVM addresses) + mirror-node USDC balances + `debtOf` + `buyerOwed`. `Cache-Control: no-store` |
| `GET /api/pools` | pool contracts (`getPoolMetrics`, `limits`) + agents `GET /agents` for names, fees and claims. **Works with the agents down**: agent-only numbers are `null` |
| `GET /api/trades` | agents `GET /trades`, each row checked against the contracts' events (`syncing`, the USDC Escrow locked); `stage`, `waitingOn`, `q`, `sort`, `limit`, `offset`. **Works with the agents down**: the trades with a policy, from the contracts alone, and `X-Agents-Online: false` |
| `POST /api/trades` | agents `POST /trades`, with the seller's own UPI ID (`sellerUpiId`, required; `sellerUpiName`) and an optional `leadInsurer` (the seller's agent takes that insurer's offer first, the cheapest others fill the rest); 201 + `Location: /api/trades/{id}` |
| `GET /api/trades/{id}` | agents `GET /trades/:id` and the contracts at once (`src/server/trades.ts`): the money facts (amounts, cover, fees, shares, escrow, buyer lock, claim, transactions) come from PolicyManager, Escrow and BuyerLock (`src/server/chainTrades.ts`), the workflow from the agents; `syncing` when they disagree. **Works with the agents down** once the trade has a policy (`agentsOnline: false`). Its ETag is the trade's version |
| `POST /api/trades/{id}/actions` | `{ action, ... }` → the matching agents route (`cover`, `seller-approve`, `requote`, `buyer-payment`, `seller-payment`, `hold`, `claim`, `repay`, `recovery/:id/recheck`, `recovery/:id/write-off`). Returns `{ trade, verificationUrl? }`; `If-Match` → 412 `TRADE_CHANGED` |
| `GET /api/listings`, `GET /api/listings/{id}`, `POST /api/listings` | agents `/listings`; `status`, `sort`, paging; POST is 201 + `Location` |
| `GET /api/matches` | agents `/matches` (already ranked) |
| `POST /api/matches/{id}/trade` | agents `POST /matches/:id/trade`: the seller picks a listed buyer, with the seller's UPI ID (`sellerUpiId`, required). The trade uses the buyer's own wallet from the listing |
| `GET /api/wallets/{address}` | mirror node: whether a wallet is a Hedera account that can receive the trade token (associated, or free automatic associations). When a buyer connects a wallet, the buy form checks it before listing, since Escrow releases the USDC to that wallet. `no-store` |
| `GET /api/agents` | agents `GET /agents` |
| `GET /api/ens` | agents `GET /ens` (the agents' ENS identities under `taintzero.eth`, verified live; cached 30 s) |
| `PUT /api/approvals/{id}/decision` | agents `POST /approvals/:id`; the same decision twice is a 200, the other one a 409 |

**Every route goes through `route()` in `src/server/api.ts`.** Don't write a bare `export async function GET`. It gives:

- **Errors** as RFC 9457 Problem Details (`application/problem+json`: `type`, `title`, `status`, `detail`,
  `instance`, `code`, `requestId`, `errors[]` with a JSON `pointer` or `parameter` per field). Throw `Problem` or let
  an `AgentsApiError` through: unreachable agents are 503 `AGENTS_UNAVAILABLE` with `Retry-After`, a timeout 504, a
  refused token 502 `UPSTREAM_MISCONFIGURED`, a state conflict 409. Malformed JSON is 400, a body that doesn't fit is
  422 `VALIDATION_FAILED`, a bad query parameter 400 `INVALID_QUERY`, a malformed ID 404. Unexpected errors are 500
  `INTERNAL` with no internals. The client (`lib/queries/http.ts`) reads these into `HttpError`.
- **Reads**: `ok(request, body, cache)` sets `Cache-Control` and an `ETag` and answers 304 when unchanged (polls are
  cheap); `page()` adds `X-Total-Count` and `Link`. Private values use `"no-store"`.
- **Writes**: same-origin only (no CORS), 30 a minute per client (429 + `Retry-After`; reads 600). Creating or acting
  goes through `idempotent()`: send `Idempotency-Key` (the hooks send one per click) and a retry replays the first
  answer.
- **Logs**: one JSON line per request (`requestId`, method, path, status, duration, error code), never bodies or
  personal data. `X-Request-Id` is echoed or generated.
- **Shared reads** are cached briefly in `src/server/memo.ts` (chain reads 5 s, contract settings 5 min) and dropped
  after any write (`forgetLive()`).

There is no end-user sign-in: one operator runs both agents (see "The role toggle" below), and the agents API token
stays on this server. Ownership checks need user accounts first (Known gaps).

### The trade room

One view, one card per stage, each showing only the actions `trade.actions[role]` allows: bank check → quotes and
cover (`set_cover`, `approve_cover`, `requote`) → escrow and UPI (QR from the agents' `upiUri`, drawn from the UPI ID the seller gave on `/new`; `buyer_payment`,
`seller_payment` with an optional 12-digit UTR) → cover period (`report_hold`, `retry_claim`) → recovery (letter,
`recheck_hold`, `repay`, `write_off` with the approver's name) → timeline. The sidebar lists contract transactions,
topic links and proof/trace hashes, all as the agents return them.

The **role toggle** (seller/buyer, `lib/stores/role.ts`) is only a view setting: the agents hold both parties' keys
today, so either view can act.

## Building the UI

The new-order page (`/new`: `trade/create/*`) is the reference. Its ticket preview (`OrderTicket.tsx`), form card and
position card show the look, the motion and the data states every page should have. Read it before building a view.

### Look and feel

- **Use the design tokens, never raw colours.** `bg-surface`, `bg-canvas`, `text-foreground`, `text-muted`,
  `border-tint/[0.08]`, `bg-brand`, `text-success-light`, `text-warning-light`, `text-danger-light` and the rest in
  `packages/ui/src/tailwind/theme.css`. They switch with the light and dark themes.
- **Cards** are `rounded-2xl border border-tint/[0.08] bg-surface p-4 sm:p-6`; hero cards like the ticket use
  `rounded-3xl`. Numbers use `tabular-nums` (and `font-mono` for amounts and IDs), so they don't jiggle as they change.
- **Reuse before you build.** `@taintzero/ui` has `Skeleton`, `ErrorState`, `EmptyState`, `SelectModal`, `toast`;
  `components/shared` has `QueryErrors` (`RefreshError`, `InlineError`, `OfflineBanner`), `StatusTag`, `HelpDrawer`, `CopyField`;
  `trade/create/formParts.tsx` has `Field`, `Segmented`, `Highlight`, `AutoHeight`, `Notice`, `PositionCard`.
- **Mobile first.** Every layout works at 360 px. Two columns become one column in reading order (see `OrderLayout`:
  form, ticket, notes and matching buyers, then the summary with the submit button), not tabs and not a squeezed grid.

### Motion (framer-motion)

Motion explains a change; it never decorates for its own sake.

- **Enter:** cards fade up 8–16 px over 0.3–0.6 s with the shared ease `[0.22, 1, 0.36, 1]` (`EASE` in `formParts.tsx`,
  presets in `src/lib/motion.ts`). Stagger the children of a card (`staggerChildren` 0.04–0.08) instead of animating
  each card on its own clock.
- **Values that change** tween (`AnimatedNumber` in `OrderTicket.tsx`) or blur-swap (`Swap`), so the user sees what
  moved. Don't re-mount a block just to show a new number.
- **Toggles slide a shared pill** (`layoutId` in `Segmented`). Switching a tab or a side changes only what depends on
  it: **never re-mount the page or its layout on a toggle.** Keep the shell mounted and swap the fields inside
  `AnimatePresence mode="wait"`, wrapped in `AutoHeight` so the card resizes smoothly instead of jumping.
- **Lists** animate items in and out (`AnimatePresence` + `layout`). Notices and field errors expand in height, so
  nothing below them snaps.
- **Press feedback** on primary buttons: `whileTap={{ scale: 0.985 }}`; hover lifts of 2 px at most.
- **Keep it quick and calm:** 150–350 ms for state changes, at most 600 ms for a first entrance, no bouncing loops.
  Only `animate-ping` on a live dot and `animate-pulse` on skeletons repeat.
- **Respect reduced motion.** Wrap animated sections in `<MotionConfig reducedMotion="user">` or check
  `useReducedMotion()`. WebGL shapes (`MorphingAgentBlock`, `getInsurer3DModel`) render only after mount.
- **Animate `transform` and `opacity`.** Height animates only through `AutoHeight` or `height: "auto"` on exit and
  enter, never on every frame of a scroll.

### Words

**Show it, don't explain it.** The UI should read like an instrument panel, not a manual.

- A heading of 2–4 words and at most one line of subtitle per page. Field labels of 1–3 words ("You sell",
  "Cover period"). Hints are one short clause in `text-[11px] text-muted`.
- Put the explanation where the question comes up: a one-line hint, a `title` tooltip, or the `HelpDrawer` ("How P2P
  works"). Never put a paragraph in a card.
- Buttons say what happens: "Open protected trade", "List me as a buyer". Not "Submit" or "Continue".
- Statuses are tags (`StatusTag`, `ToneTag`), not sentences. Numbers carry units: `12.50 USDC`, `₹1,187`, `7 days`.
- Error text says what failed and what to do, in one sentence: "Couldn't load your balances. The agents service is
  starting up or briefly down. Try again in a minute." Never show a stack trace, an error code, an HTTP status, or
  "Something went wrong". Server-side, `messageFor()` in `src/server/agents.ts` turns every agents error into such a
  sentence; the client (`lib/queries/http.ts`) does the same for answers without Problem Details.

### Data states

Every view that loads data handles all of these. Review a PR against this list:

| State | Show |
| --- | --- |
| Loading, nothing yet | A skeleton shaped like the content (`Skeleton`, or `DottedBar pulse` inside the ticket). Never a spinner on a blank page, never `0` or `—` as if it were data |
| Loaded, empty | `EmptyState` or one muted line saying what will appear here |
| Failed, nothing to show | `ErrorState` (whole page) or `InlineError` (one panel) with the server's message and a Retry button |
| Failed refresh, old data on screen | Keep the data. Add `RefreshError` above it with the time it was loaded and Retry. **Never replace a working page with an error because a poll failed**: `if (!data) error; else render + banner` |
| A service is down (`isServiceDown(err)`) | Keep the page: its heading, its form, the last data. One `OfflineBanner` at the top says so; only what needs that service is disabled (submit buttons, trade steps via `<fieldset disabled>`, approvals). Panels that depend on it say so in one muted line, not a red box each |
| A value the server couldn't read | `ReadValue` with `value: null` shows "unreadable" and its `error`. Never fall back to 0 |
| Submitting | The button shows a spinner and a "…ing" label and is disabled. The rest of the form stays as it was |
| Submit failed | A toast for the heads-up **and** an `InlineError` under the button that stays until the next try |

### Calling the API

- Data comes only through hooks in `src/lib/queries/` → `getJson` / `getPage` / `postJson` / `putJson`
  (`lib/queries/http.ts`). Never call `fetch` in a component.
- **Poll only what changes, only while it matters.** Use `poll(ms)` for `refetchInterval`: it backs off while a
  service fails and stops on a 4xx. Background context polls every 30 s; only live views (the insurer console, a busy
  trade) poll faster. Polling pauses in hidden tabs.
- **One cache entry per resource.** Two hooks reading the same endpoint share a `queryKey` (use `select` to reshape),
  so the page fetches it once.
- **Debounce input-driven queries** (`useMatches` waits 400 ms) and keep the last result on screen
  (`placeholderData: keepPreviousData`) so typing doesn't flash skeletons or send a request per key.
- **Memoize derived data** that loops over API results (`useMemo` keyed on the query data and config). Don't memoize
  cheap arithmetic.
- **Writes send an `Idempotency-Key`** (`newIdempotencyKey()`, one per click or submit), and trade actions send
  `If-Match` (`lastEtag`). After a write, invalidate exactly the queries it changed.
- Mutations never retry on their own (`QueryProvider`); the user decides, with the error in front of them.

### Share images (Open Graph)

Every page has an `opengraph-image.tsx` beside it. The cards are drawn in code (`src/lib/og/ticket.tsx`: logo, icons
and the ticket are SVG shapes rendered by `next/og`, styled after `OrderTicket`); there are no image files. What each
card says is in `src/lib/og/cards.ts`.

- Static pages (`/`, `/new`, `/trades`, `/agents`, `/agents/info`) are rendered once at build, from
  `apps/agents/config/agents.json` like the landing page.
- `/pool` reads `loadPoolOverview()` (`src/server/pools.ts`, shared with `GET /api/pools`) and `/trades/[id]` reads
  `loadTrade()` when the link is fetched. Each waits at most 4 s (`liveOrNull`), then falls back to a static card.
  The trade card shows amounts, stage, cover and insurers only: never a buyer name, UPI ID or UTR.
- Titles and descriptions go through `pageMeta()` (`src/lib/og/meta.ts`), which fills the Open Graph and Twitter tags.
  Absolute image URLs use `SITE_URL` (default `https://taint0.vercel.app`).
- The bundled font (Noto Sans, Latin) has one weight and no ₹ glyph, so rupee amounts read "INR".

## Configuration

`src/env.js` (server, zod-validated) and `.env.example`:

- `AGENTS_API_URL` (default `http://127.0.0.1:4200`), `AGENTS_API_TOKEN` (needed when the agents API is not local).
- `HEDERA_JSON_RPC_URL` (default `https://testnet.hashio.io/api`), `HEDERA_MIRROR_URL` (default testnet mirror).
- `SITE_URL` (optional, default `https://taint0.vercel.app`): this app's public URL, for absolute share-image links.
- `NEXT_PUBLIC_PROJECT_ID` (Reown) is the only public variable.

Contract addresses and ABIs come from `@taintzero/contracts/deployments` (`hedera-testnet.json`, `abi/*.json`), the
files the deploy script writes. A redeploy updates them; never paste an address into the app.

## Known gaps between the UI and the backend

The backend wins each of these.

| Gap | Where it stands |
| --- | --- |
| Pool deposits / staking | `InsurancePool.deposit/withdraw` are `onlyOwner`; staking is PLAN build step 4. `/pool` is read-only and says "not available yet". No APY is shown |
| Wallets | A wallet is optional. A buyer who connects one (AppKit) sends it as `buyerWallet`, so the bank proof is bound to it and the USDC is released to it, and signs `markPaymentStarted` from it; the buy form then checks the wallet can receive the token. Without one, the listing omits `buyerWallet` and the agents use the buyer agent's wallet (the USDC lands there). Withdrawing the buyer's lock after the cover (`BuyerLock.releaseLocked` / `withdrawBuyer`) has no button yet. The seller form doesn't ask for a wallet: the agents sign the seller's transactions. Only the dispute letter needs the seller's wallet, to sign for access |
| One buyer, one seller | The agents hold one buyer and one seller key; there is no per-user account. The role toggle only changes the view |
| Pool per-trade cap vs agents' limit | Pools' `maxPerTrade` is 100 USDC on-chain while `perTradeLimitInr` in `agents.json` is ₹2–3 L; bigger trades are refused by the contract. The form shows both |
| Buyer-lock forfeit | BuyerLock is deployed (v3) and the quotes carry `lockBps`, but the recovery agent never calls `openReview`/`proposeForfeit`, so the forfeit path can't run yet |
| Write-off confirmation | The UI approves a write-off (agents propose it on PolicyManager); the contract owner confirms it outside the app |
| No sign-in, no ownership checks | Nobody logs in: the agents act for one buyer and one seller. `/api` limits writes to same-origin and rate-limits them, but anyone who can open the app can act. Per-user auth needs accounts in the agents first |
| In-memory API state | Idempotency keys, rate limits and the read cache live in one server process: they reset on restart and aren't shared across instances. A shared store (e.g. Redis) is needed before running more than one |
| Offline order-form settings | With the agents down, `/api/trade-config` serves the `agents.json` the app was built with. `tradeLimits` there mirror the request bounds hard-coded in `apps/agents/src/api.ts`; they only shape the preview, since nothing can be submitted offline. Move them into `agents.json` to give them one owner |
| Agents and evidence APIs | Only this app's `/api` follows the conventions above. The agents API (`apps/agents`) and evidence API (`apps/evidence`) keep their own error shape and verb-style paths (`/trades/:id/seller-approve`) |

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

Without the agents running, `/pool` still shows live pool balances and caps; `/new` still renders the form and preview
with submitting disabled; `/trades` and `/trades/[id]` show every trade that has a policy from the contracts, with
the agents' parts (proofs, quotes, activity, actions) marked unavailable; the other pages keep their layout with an
"Agents are offline" banner.

To exercise the full trade flow offline, run the agents' real `apiServer`, `Buyer`, `Seller`, `Recovery` and `Matcher`
on an in-memory store with the test helpers in `apps/agents/test/helpers.ts` (`evidenceStub`-style proofs signed by
the evidence attester, `fakeChain()`, a publish function that saves to the store, one insurer signing quotes with
`signQuote`), as `apps/agents/test/flows.test.ts` does, and point `AGENTS_API_URL` at it.
