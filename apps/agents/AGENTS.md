# Agents: instructions for coding agents

Read [README.md](README.md) first. Rules for changing this folder:

1. **No hardcoded IDs, keys, prices or limits.**
   - Accounts, topics, endpoints and models come from `.env`, validated in `src/config.ts`.
   - Pricing and personas come from `config/agents.json`.
2. **The model never signs or moves money.**
   - Code checks the proof and limits before the model is asked.
   - Code checks the model's answer afterwards, per offer: only cover levels open for this buyer (`tiersByGroup`,
     pool room, approval), band clamp, 0.1% floor, 10% cap, share cut to that level's pool limits.
   - A claim never pays more than the bank held: cover above 100% pays only for money held beyond the trade.
   - Code signs and posts.
   - Keep tools read-only, except Alpha's capped x402 purchase.
3. **Verify, don't trust.** Every agent re-checks evidence-service statements against the pinned attester (`src/evidence.ts`):
   - insurers check the bank proof;
   - the seller checks every quote signature;
   - insurers check a hold before they record a claim, and both they and the recovery agent check the posted claim
     transaction on-chain (`Chain.claimSucceeded`) before they act on a hold.
4. **Nothing private on a topic.** No buyer ID, names, account numbers, UPI IDs or balances: only hashes and the
   rounded numbers already in `src/messages.ts`. The model never sees the buyer ID either.
5. **No faked contract steps.** Until a contract address is set, `src/chain.ts` throws `ContractsNotReady` and the
   workflow notes it. Never stub a success.
6. **Formats are shared contracts.**
   - `src/quote.ts` (`Quote`) and the ABIs in `src/chain.ts` must match what Dev A deploys.
   - Statement types come from `apps/evidence/src/types.ts`.
   - Change both sides together.
   - The HTTP API (`src/api.ts`) is the web app's contract: its adapters (`apps/web/src/lib/adapters/*`) and the
     shapes in `packages/types` change in the same commit as a route.
   - `GET /config` and `GET /accounts` serve only what the agents own (`config/agents.json`, account identities). The
     web app reads contract values (pool metrics and caps, cover length range, debt) from the chain itself; don't add
     chain reads to those routes.
7. **OpenAI API usage** (`src/model.ts`, `src/recovery.ts`):
   - OpenAI TypeScript SDK, Responses API.
   - Structured output (`text.format`, strict JSON schema) for the quote answer; strict function tools.
   - `tool_choice` is `auto`; the last round uses `none`.
   - No `temperature`.
   - Reasoning effort set explicitly.
   - `store: false`: the letter carries the seller's UPI reference.
   - Keep the instructions and tool list stable per agent, so they are cached.
8. Run `bun run test` and `bun run typecheck` after every change; add a test with every rule. Tests sign statements
   with the real evidence-service code (`test/helpers.ts`) so a format drift between the apps fails them.

## File map

| File | Role |
| --- | --- |
| `src/index.ts` | Wires and starts everything |
| `src/config.ts`, `config/agents.json` | Settings and their validation |
| `src/bus.ts` | Polls the four topics from the mirror node, checks schema and payer, stores, wakes agents |
| `src/insurer.ts`, `src/prompts.ts`, `src/model.ts` | Insurer pipeline, system prompts, model tool loop |
| `src/pricing.ts`, `src/pools.ts` | Risk groups, formula, learning, limits; live pool state |
| `src/fraud.ts` | Vanguard's fraud score, its x402 endpoint, Alpha's x402 client |
| `src/buyer.ts`, `src/seller.ts`, `src/recovery.ts` | The other three agents |
| `src/evidence.ts`, `src/quote.ts`, `src/chain.ts`, `src/hedera.ts`, `src/keys.ts` | Evidence client and checks, EIP-712 quotes, contracts, Hedera, keys |
| `src/store.ts`, `src/trace.ts`, `src/api.ts` | SQLite records, step traces, HTTP API |
| `scripts/setup-testnet.ts`, `scripts/run-trade.ts` | One-time Hedera setup; guided end-to-end trade |
| `src/ens.ts`, `src/ens-standards.ts` | ENS identities (Sepolia ENSv2): resolve, verify owned accounts / ERC-8004 link, `verifySigner` for the seller, status writes |
| `scripts/ens/*` | ENS setup: `register`, `fleet` (subtree, resolvers, EAC, prune/spawn), `erc8004`, `records`, `check`; see `docs/ENS_INTEGRATION.md` |
