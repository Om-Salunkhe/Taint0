# Run Taint Zero locally (Windows, PowerShell)

Four processes: evidence (:4000), agents (:4200, fraud x402 :4300), web (:3000), and the Reclaim callback forwarder.
Run each in its own terminal from the repo root (`Taint0`).

## 0. One-time setup

```powershell
git checkout master
git pull
bun install
```

Env files (gitignored, never commit or paste them):

| File | Must have |
| --- | --- |
| `apps/evidence/.env` | `RECLAIM_ORG_SECRET` (write it with the Reclaim MCP `issue_org_token`), `ATTESTER_PRIVATE_KEY`, `ATTESTER_ID_SALT`, `ATTESTER_CHAIN_ID=296`, `ATTESTER_VERIFYING_CONTRACT` (v3 verifier), `PORT=4000` |
| `apps/agents/.env` | v3 addresses (`POLICY_MANAGER_ADDRESS`, `ESCROW_ADDRESS`, `BUYER_LOCK_ADDRESS`, 3 pool addresses from `packages/contracts/deployments/hedera-testnet.json`), the 6 agent account IDs and keys, the 4 topic IDs, `EVIDENCE_URL=http://localhost:4000`, **`OPENAI_API_KEY`**, `INSURER_MODEL` / `RECOVERY_MODEL` set to OpenAI model names, `SELLER_UPI_ID` (else the buyer sees no QR code) |
| `apps/web/.env` | copy of `apps/web/.env.example` with `NEXT_PUBLIC_PROJECT_ID` set (Reown project ID; any non-empty value lets the app start, but wallet connect needs a real one) |

Don't start the web app with `SKIP_ENV_VALIDATION`: it also drops the default `AGENTS_API_URL`, and every page then
says "agents service is not available".

## 1. Evidence service

```powershell
bun run dev:evidence
```

Ready when `http://localhost:4000/v1/checks` lists `pass_sbi`.

## 2. Reclaim results to your machine

Reclaim must reach `POST /reclaim/callback` on port 4000. Locally, either:

- ask Claude to run the Reclaim MCP tool `proxy_callback_events` with port `4000`, path `/reclaim/callback` (lives
  only while that Claude session runs), or
- run a tunnel (`cloudflared tunnel --url http://localhost:4000`) and point an org webhook subscription at
  `<tunnel>/reclaim/callback`. The trycloudflare URL changes on every restart; update the subscription each time.

## 3. Agents

```powershell
bun run dev:agents
```

Ready when the log prints `[api] http://127.0.0.1:4200` and `contracts set`.

## 4. Web app

```powershell
bun run dev:web
```

Open <http://localhost:3000/new>.

## 5. One trade, step by step

1. `/new` → **Sell USDC**, amount (≤ seller's balance), price, cover period → **Open protected trade**.
2. The trade room opens at "Waiting for the buyer's bank check". The buyer's agent has started a Reclaim `pass_sbi`
   session through the evidence service.
3. **Buyer** clicks **Open the bank check** (or "Open" next to the proof), signs in to SBI netbanking on Reclaim's
   page. Then don't touch anything: Reclaim's agent reads the YONO Transactions page for 1–3 minutes.
4. The result comes back through the callback; the evidence service signs the attestation; the buyer's agent posts
   the request on HCS; the three insurers quote (needs `OPENAI_API_KEY`).
5. Seller's agent picks cover → `createPolicy` → `Escrow.lock`.
6. Buyer pays the seller by UPI (QR needs `SELLER_UPI_ID`), then both run the payment proofs (`upi_sent_sbi`,
   `upi_received_sbi`) → `Escrow.release`.

## Watch-outs

- **Sandbox quota:** the Reclaim org is in SANDBOX with a small number of verifications left until the reset
  (check `sandboxLimits` on any session). One full trade uses three (bank check + two UPI proofs).
- A Reclaim session expires 30 minutes after it starts. A restart of the evidence service or agents drops in-flight
  state: start a new trade, don't retry the old one.
- Hedera testnet RPC / mirror timeouts show up as `[bus] ... timeout` and `margin withdrawal failed` in the agents
  log; on a weak network the trade steps stall.
