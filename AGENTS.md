# Taint Zero: instructions for coding agents

Read [README.md](README.md) for the product, then the `AGENTS.md` in the folder you are changing:
[apps/web](apps/web/AGENTS.md), [apps/agents](apps/agents/AGENTS.md), [apps/evidence](apps/evidence/AGENTS.md).

## Where the truth lives

The web app is a window onto the system. It does not decide anything. Each fact has one owner, and every other part
reads it from that owner:

| Fact | Owner | Read it from |
| --- | --- | --- |
| Money, policies, escrow, claims, debt, pool balances and limits | Contracts on Hedera testnet (`packages/contracts`) | Chain reads (the web app's `src/server/contracts.ts`, from `deployments/`) |
| Bank facts (balance, UPI payments, holds) | Evidence service (`apps/evidence`), as signed EIP-712 attestations | Evidence API, verified against the pinned attester |
| Prices, quotes, cover choice, matching, recovery | Agents (`apps/agents`) and their HCS topics | Agents HTTP API (`:4200`) and the topics |
| Pricing settings, personas, cover levels, agent limits | `apps/agents/config/agents.json` | Agents API `GET /config`; never copied into the UI |
| Shared TypeScript shapes for the UI | `packages/types` | Import `@taintzero/types` |

Rules that follow from this:

1. **Don't move logic into the UI.** If the UI needs a number (a fee, a limit, a rate, a status), get it from the
   owner above. If no API serves it yet, add the endpoint to the owning service, not a constant in `apps/web`.
2. **Never fake a step that belongs to a contract or an agent.** A missing backend shows as "not available yet" in the
   UI, not as a simulated success. The agents already do this (`ContractsNotReady`); the web app must too once it is
   wired up.
3. **Interfaces change together.** The EIP-712 types in `apps/evidence/src/attester.ts`, `apps/agents/src/quote.ts`
   and the contracts are one contract. The agents API and the web app's adapters are another. Change both sides in the
   same commit.
4. **Nothing private leaves its service.** No raw bank values, buyer IDs, account numbers or UPI IDs on topics, in
   logs or in browser bundles. The agents API token stays on a server.
5. **No secrets in git.** Every service has its own `.env` (gitignored) and a `.env.example`. Never print or commit
   `.env` contents or private keys.

## How the system works

Three parts, each with one job. The **contracts** hold the money and enforce the rules, the **agents** make every
decision, and the **web app** shows their state and passes the user's choices on. The evidence service proves bank
facts for all of them.

```
            ┌──────────── browser ────────────┐
            │  apps/web pages (React)          │
            └───────────────┬──────────────────┘
                            │ /api/* (same origin; Problem Details errors)
            ┌───────────────▼──────────────────┐
            │  apps/web route handlers (BFF)   │── viem reads ──▶ contracts (pools, PolicyManager, BuyerLock)
            └───────────────┬──────────────────┘                  + mirror node (USDC balances)
                            │ HTTPS + bearer AGENTS_API_TOKEN
            ┌───────────────▼──────────────────┐
            │  apps/agents (:4200)             │── HCS topics: requests · quotes · decisions · evidence
            │  buyer · seller · Sentinel ·     │── signed txs ──▶ Escrow, PolicyManager, InsurancePool ×3, BuyerLock
            │  Vanguard · Alpha · recovery     │── x402: Alpha buys Vanguard's fraud check (:4300)
            └───────────────┬──────────────────┘
                            │ start proofs, read signed statements
            ┌───────────────▼──────────────────┐
            │  apps/evidence (:4000) + Reclaim │── EIP-712 attestations, checked on-chain by AttestationVerifier
            └──────────────────────────────────┘
```

### One protected trade, end to end

1. **Open.** The seller fills in `/new`; the web app sends `POST /api/trades` to the agents. The buyer's agent
   starts a Reclaim proof of the buyer's bank account through the evidence service, and the UI opens that page.
2. **Prove.** The buyer signs in to their own netbanking. The evidence service signs rounded facts (salary seen,
   balance covers the trade, sudden incoming money), never the balance or the account number. The buyer's agent posts
   the request, with hashes only, on the **requests** topic.
3. **Quote.** Sentinel, Vanguard and Alpha each check the proof against the pinned attester, place the buyer in a
   risk group, and price the freeze risk with the formula in `config/agents.json`. The model may move the price only
   within its band, and code checks every offer before it is signed. Each posts a signed EIP-712 menu of cover
   levels, or a refusal, on the **quotes** topic.
4. **Insure and lock.** The seller's agent checks every signature and takes the cheapest offers that fill the cover
   (its rule: preferred level, upgrade if cheap, fallback). It calls `PolicyManager.createPolicy` (pays the fees,
   reserves cover in each pool by share), then `Escrow.lock` the USDC until the payment deadline. Big trades
   wait for the seller's approval first, and insurers can hold a trade for a person on their team.
5. **Pay.** The buyer pays by UPI to the seller's QR code. Both sides prove the payment. When the proofs match,
   `Escrow.release` sends the USDC to the buyer, keeps the risk group's lock in `BuyerLock`, and the cover period
   starts.
6. **Claim, if the bank holds money.** If the seller's bank holds money over that UPI payment, the seller proves the
   hold. `PolicyManager.claim` pays the smaller of the hold and the cover: from the buyer's lock first, then the pools
   by share. The payout is a debt the seller repays if the bank releases the money. The recovery agent writes the
   letter, rechecks the hold, and proposes a write-off when it is final.
7. **Close.** With no claim, the buyer's lock comes back after the claim window (`BuyerLock.releaseLocked`), and the
   pools keep the fees.

The buyer side can also **list** first (`POST /api/listings`): one bank proof, then the matching agent lists the
buyer by risk group, so sellers can see who fits a sale (`GET /api/matches`).

### Where to change what

| You want to change | Change it in | Then |
| --- | --- | --- |
| A price, fee cap, cover level, persona, limit | `apps/agents/config/agents.json` | The UI picks it up from `GET /config`; no web change |
| What an insurer or the seller's agent decides | `apps/agents/src/*` | Add a test; if the API shape changes, update `packages/types` and the web adapters in the same commit |
| What the chain enforces, or where money goes | `packages/contracts` | Redeploy, update `deployments/`, the agents' ABIs (`src/chain.ts`) and EIP-712 types together |
| A bank fact or attestation | `apps/evidence/src/attester.ts` | Same commit: `apps/agents/src/quote.ts` / `evidence.ts` and `AttestationVerifier` |
| How a page looks or behaves | `apps/web` | Follow "Building the UI" in [apps/web/AGENTS.md](apps/web/AGENTS.md) |
| An `/api` route | `apps/web/src/app/api` | Go through `route()` in `src/server/api.ts`; follow the API conventions in apps/web/AGENTS.md |

Deploying (web on Vercel; agents, evidence and Demo Bank on Render): [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
The live backend: agents API https://taintzero-agents.onrender.com, evidence https://taintzero-evidence.onrender.com, Demo Bank https://taintzero-demo-bank.onrender.com.

## Repo map

| Path | What it is | Port |
| --- | --- | --- |
| `apps/web` | Next.js 15 UI over the agents API and the contracts (no mock data); see its AGENTS.md | 3000 |
| `apps/agents` | Six agents (Sentinel, Vanguard, Alpha insurers; buyer, seller, recovery) and their HTTP API | 4200 (API), 4300 (fraud x402) |
| `apps/evidence` | Reclaim-based bank proofs; signs attestations | 4000 |
| `apps/demo-bank` | Labelled test bank used for hold proofs (`hold_demo`) | 4100 |
| `packages/contracts` | Solidity v2: PolicyManager, Escrow, InsurancePool ×3, AttestationVerifier. Addresses and ABIs in `deployments/` | — |
| `packages/types` | Shared UI types (`@taintzero/types`) | — |
| `packages/ui` | Shared React components (`@taintzero/ui`) | — |
| `docs/` | `PLAN.md` (full plan and build order), `CONTRACTS_V2.md`/`CONTRACTS_V3.md` (contract interface), `DEPLOYMENT.md` (Vercel + Render), `BUYER_LOCK_INTERFACE.md` (proposal) | — |

## Commands

Bun workspaces. Run from the repo root unless a folder's docs say otherwise.

```bash
bun install
bun run dev:web | dev:agents | dev:evidence | dev:demo-bank
bun run build          # web production build
bun run test           # evidence, demo-bank and agents tests
bun run typecheck      # evidence, demo-bank and agents
```

- Type-check the web app with its own TypeScript 5: `cd apps/web && node_modules/.bin/tsc --noEmit`. The root
  `node_modules/.bin/tsc` is TypeScript 7 (pulled in by `packages/contracts`) and rejects the web tsconfig.
- Contracts use npm, not Bun: `cd packages/contracts && npm install --workspaces=false && npm test`.
- After a change, run the checks for every folder you touched, and the web build if you changed `packages/types`.

## Working style

- Read the owning service's docs before integrating with it; don't guess an endpoint or a field.
- Prefer small, typed adapters at the boundary over reshaping data deep inside components.
- When the UI and a backend disagree about a concept, the backend wins. Record the gap in `apps/web/AGENTS.md`
  ("Known gaps") instead of papering over it.
