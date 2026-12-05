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
| `docs/` | `PLAN.md` (full plan and build order), `CONTRACTS_V2.md` (contract interface), `BUYER_LOCK_INTERFACE.md` (proposal) | — |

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
