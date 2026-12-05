# ENS integration plan (ETHGlobal Agentic Markets: "Best Integration of AI Agents with ENSv2", $5,000)

## Status (live since 2026-12-06)

**Built and live on Sepolia ENSv2 + Hedera testnet.** Record: [`packages/contracts/deployments/ens-sepolia.json`](../packages/contracts/deployments/ens-sepolia.json).

| Piece | Where |
| --- | --- |
| `taintzero.eth` (owner = team deployer `0x2256…80d5`, own PermissionedResolver `0x66DA…9fE9`) | [sepolia.app.ens.domains/taintzero.eth](https://sepolia.app.ens.domains/taintzero.eth) |
| UserRegistry subtree `0x6911…F742`: `sentinel`, `vanguard`, `alpha`, `recovery`, `seller`, `buyer` `.taintzero.eth`, each owned by the agent's own key | `scripts/ens/fleet.ts` |
| One PermissionedResolver per insurer and the recovery agent; each agent's key may set only `agent-context`, `taintzero.status`, `payment-preference` (EAC `grantSetterRoles`); proven: Sentinel can write its own status and is refused on Vanguard's | `scripts/ens/fleet.ts` |
| ERC-8004 agents on Hedera testnet (`0x8004A818…BD9e`): #402 Sentinel, #403 Vanguard, #404 Alpha, #405 Recovery, #409 Seller, #410 Buyer; registration files are `data:` URIs naming the ENS name | `scripts/ens/erc8004.ts` |
| Records: addr (coin 0x80000000\|296), ENSIP-25 `agent-registration[…]`, ENSIP-28 owned account + EIP-712 consent, ENSIP-26 `agent-context` (generated from `agents.json`), ENSIP-31 USDC on Hedera, live `taintzero.status`, root `taintzero.insurers` | `scripts/ens/records.ts` |
| Seller's agent rejects any quote whose signer isn't a verified ENS identity of a live insurer (fails closed) | `apps/agents/src/seller.ts`, `src/ens.ts` |
| Insurers rewrite their own `taintzero.status` (open/paused, pool use) after quoting, with their delegated key | `apps/agents/src/insurer.ts` |
| Agents API `GET /ens`, web `/api/ens`, "Who they are, on ENS" section on `/agents/info` with live ticks | `apps/agents/src/api.ts`, `apps/web` |
| Tests: encodings against the ENSIP examples (incl. the spec's Sepolia domain separator), seller drops a pruned insurer | `apps/agents/test/ens.test.ts`, `agents.test.ts` |

Run (from `apps/agents`, keys from `.env` and `packages/contracts/.env`; all safe to re-run):

```powershell
bun run ens:register          # taintzero.eth (commit-reveal, MockUSDC)
bun run ens:fleet             # subregistry, resolvers, subnames, EAC grants
bun run ens:erc8004           # ERC-8004 on Hedera, registration files
bun run ens:records           # all records (re-run after PUBLIC_* URLs are set)
bun run ens:check             # resolve + verify every name through the Universal Resolver
bun run ens:fleet prune alpha # evolutionary loop: remove an insurer; the seller stops accepting its quotes
bun run ens:fleet spawn alpha # bring it back
```

Still open for the prize: the **live demo link** (deploy web + agents, then set `PUBLIC_WEB_URL`,
`PUBLIC_AGENTS_URL`, `PUBLIC_FRAUD_URL` and re-run `ens:erc8004` + `ens:records` to publish the endpoints).

Cost so far: about 0.004 Sepolia ETH, 8 MockUSDC, ~3 HBAR across the agents.

## Prize rules we must meet

- It must be obvious how ENS improves the agents' identity or discoverability.
- Names registered on **Sepolia or Mainnet** and resolving (Mainnet = bonus).
- Functional demo, **no hard-coded values**.
- **Working live demo link** (a video alone doesn't qualify) → the web app and agents must be deployed
  (`docs/DEPLOYMENT.md`).

## The idea in one line

Every Taint Zero agent is a name under `taintzero.eth`. The seller's agent finds the insurers by reading that
subtree, and accepts a signed quote only if the signer is an account the insurer's name has verifiably claimed on
Hedera. The name, not a config file, is the insurer's identity.

## Names

| Name | Agent | Edits its own records |
| --- | --- | --- |
| `taintzero.eth` | the team (deployer) | — |
| `sentinel.taintzero.eth` | insurer | yes |
| `vanguard.taintzero.eth` | insurer (sells the x402 fraud check) | yes |
| `alpha.taintzero.eth` | insurer | yes |
| `recovery.taintzero.eth` | recovery agent | yes |
| `seller.taintzero.eth`, `buyer.taintzero.eth`, `matcher.taintzero.eth` | rule-based agents | no |

No buyer or bank data ever goes on ENS. Risk groups, buyer IDs and amounts stay off-chain.

## What each prize bullet becomes

| Prize asks for | Taint Zero build | Spec |
| --- | --- | --- |
| A name others can find, verify and pay | Subnames above; address record for Hedera (coin type `0x80000000 \| 296`) = the agent's Hedera EVM address | ENSv2, ENSIP-11 |
| Fleet as a subtree; spawn / prune | `taintzero.eth` gets a **UserRegistry**; a `fleet` script registers a new insurer subname (spawn) and unregisters one whose pool hit its stop line or whose quotes keep losing (prune), then the seller's agent simply stops seeing it | ENSv2 subnames |
| Enhanced Access Control: delegate specific records to the agent | Each agent's names live on **its own PermissionedResolver** (EAC grants are per resolver, not per name). The team keeps root roles; the agent's key gets `grantSetterRoles` for only `agent-context`, `taintzero.status` and `payment-preference`. The insurer agent rewrites its own status (room left, fee band, paused) after every quote | ENSv2 EAC |
| Publish what it does and how to reach it (MCP / A2A) | `agent-context` = what the agent does, its cover levels and fee cap (generated from `agents.json`, not typed by hand). `agent-endpoint[web]` = its page in the web app, `agent-endpoint[a2a]` = its agents-API route, `agent-endpoint[x402]` = Vanguard's paid fraud check | ENSIP-26 |
| Link the name to an onchain agent registry | Register each agent in the **ERC-8004 Identity Registry on Hedera testnet** (`0x8004A818BFB912233c491871b3d84c89A494BD9e`, same address as Sepolia). Its registration file (a `data:` URI, no hosting) lists `{ "name": "ENS", "endpoint": "sentinel.taintzero.eth" }`. On the ENS side: text record `agent-registration[0x00010000020128148004a818bfb912233c491871b3d84c89a494bd9e][<agentId>] = "1"` | ERC-8004, ENSIP-25 |
| List the accounts it operates, each with signed consent | `accounts[296]` = the agent's Hedera EVM account; `accounts[296][0x…]` = `abi.encode(expiresAt, sig)` where the agent key signs the EIP-712 `Consent` (domain "ENS Name Owned Accounts", chainId 11155111) | ENSIP-28 |
| Which assets and chains it prefers to be paid in | `payment-preference` = USDC on Hedera testnet (HTS 0.0.429274 = `0x…068cda`): `0x0001000002012814` + `0000000000000000000000000000000000068cda` | ENSIP-31 |

## Where ENS changes behaviour (the "not cosmetic" part)

1. **Discovery** (`apps/agents/src/seller.ts`, new `ens.ts`): the seller's agent lists the insurers from the
   `taintzero.eth` subtree and reads each one's records. Removing a subname removes the insurer from the market;
   adding one adds it. `agents.json` keeps pricing settings only, not identities.
2. **Verification before money moves**: for each signed quote the seller's agent checks, from ENS alone,
   - the quote's EIP-712 signer is a verified ENSIP-28 owned account of `<insurer>.taintzero.eth` on chain 296,
   - the ENSIP-25 record links that name to its ERC-8004 agent, and the ERC-8004 entry names the same ENS name,
   - `taintzero.status` isn't `paused`.
   A forged or unregistered insurer is rejected with the reason on the decisions topic. This replaces today's check
   against keys in the local config.
3. **Payment**: Alpha pays Vanguard's x402 fraud check to `vanguard.taintzero.eth`'s address record for chain 296,
   in the asset from its `payment-preference`, instead of a configured address. Insurers withdraw their margins
   (`withdrawMargin`) to their own ENS address record. Trade fees still go through PolicyManager on-chain.
4. **Self-updating identity**: after each quote an insurer writes its own `taintzero.status` with its delegated key,
   so anyone can see live capacity on the ENS app.
5. **Web app**: the Insurers and Pool pages resolve the names live (viem ≥ 2.35 `getEnsText` / `getEnsAddress` on
   Sepolia), show each verification tick (owned account ✓, ERC-8004 ✓, payment ✓), and link to
   `sepolia.app.ens.domains`. No ENS value is hard-coded.

## Build steps

| # | Step | Where | Needs |
| --- | --- | --- | --- |
| 1 | Register `taintzero.eth` (commit, wait 60 s, register; pay ~8 MockUSDC) | `packages/ens/scripts/register.ts` (new, viem) | Sepolia ETH + MockUSDC on the deployer wallet |
| 2 | Deploy UserRegistry for `taintzero.eth`, `setSubregistry` | same | — |
| 3 | Deploy one PermissionedResolver per agent (VerifiableFactory), create the subnames on it | `scripts/fleet.ts` | — |
| 4 | Register each agent in ERC-8004 on Hedera testnet (each agent's own key), write registration files | `scripts/erc8004.ts` | agents' Hedera keys (already in `apps/agents/.env`) |
| 5 | Write records: addr(296), `agent-context`, `agent-endpoint[*]`, `agent-registration[…]`, `accounts[296]` + consent, `payment-preference` | `scripts/records.ts` | public URLs from deployment |
| 6 | Grant each agent's key setter roles for its own keys | `scripts/fleet.ts` | — |
| 7 | Agents: `ens.ts` (resolve + verify), seller discovery and quote check, insurer status writes; tests | `apps/agents/src` | Sepolia RPC URL |
| 8 | Web: live ENS reads + verification ticks | `apps/web/src/server/ens.ts`, Insurers/Pool views | — |
| 9 | Fleet spawn / prune command (stretch) | `scripts/fleet.ts` | — |
| 10 | Deploy web + agents for the live demo link; README section on ENS | `docs/DEPLOYMENT.md` | Vercel/Render |

Addresses (Sepolia ENSv2, from docs.ens.domains/learn/deployments): ETHRegistrar
`0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3`, ETHRegistry `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4`,
VerifiableFactory `0xda70306c98e97ece36f997a21368e53298572991`, PermissionedResolverImpl
`0x115eb53f0c60696633855f90b138178fb40b2b2c`, UserRegistryImpl `0x0822d199699f0a9d378617817a1439663234a126`,
UniversalResolverV2 `0x24e1d8e068620b647ca097f961a61055f4f42d72`, MockUSDC `0x240b0316df57887dbbe58b586508b19e633a14aa`.

## Decisions for the team

- **Sepolia or Mainnet**: Sepolia is free (test tokens). Mainnet gives bonus points but costs real money (~$8/yr for
  the name plus gas for every subname, resolver and record). Recommendation: Sepolia now, mirror to Mainnet only if
  time allows.
- **Wallet**: the deployer key signs the Sepolia transactions; it needs Sepolia ETH (faucet) and ~10 MockUSDC.

## Notes

- ENSIP-25/26/28/31 are drafts; key formats follow the spec text as of 2026-12-05.
- `ens-cli` (github.com/ensdomains/ens-cli) is an unreleased preview that only returns unsigned calldata; the scripts
  use viem directly. `ens --mcp` can still give a Claude session ENS context.
- ENS docs for agents: `https://docs.ens.domains/llms-full.txt`.
