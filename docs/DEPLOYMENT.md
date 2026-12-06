# Deploying Taint Zero

The web app runs on **Vercel**. The agents run on **Render**, with the two services they depend on: the evidence
service and Demo Bank. The contracts are already live on Hedera testnet (`packages/contracts/deployments`); nothing
here deploys them.

```
browser ──▶ Vercel: apps/web (Next.js pages + /api routes)
                │  AGENTS_API_URL + AGENTS_API_TOKEN (server only)
                ▼
            Render: apps/agents ──▶ Render: apps/evidence ◀── Reclaim callback
                │                        │
                │                        └──▶ Render: apps/demo-bank (hold proofs)
                ▼
            Hedera testnet: contracts, HCS topics, mirror node
```

Deploy in this order: evidence → demo bank → agents → web. Each step needs the URL of the one before it.

## Live services

| Service | URL | Health |
| --- | --- | --- |
| Agents API | https://taintzero-agents.onrender.com | `/health` (every other route needs the bearer token) |
| Evidence | https://taintzero-evidence.onrender.com | `/health`; the signer at `/v1/attester` |
| Demo Bank | https://taintzero-demo-bank.onrender.com | `/health` |
| Web app | Vercel (set `CORS_ORIGINS` on the evidence service to its URL once it is live) | |

`render.yaml` sets the URLs the services use to reach each other (`EVIDENCE_URL`, `DEMO_BANK_URL`). Change them there
if a service ever moves.

## Before you start

- A Hedera testnet operator and the six agent keys (from the team, never from git), the Reclaim org secret, and an
  OpenAI key. See each service's `.env.example`.
- Every secret goes in the host's environment settings. No `.env` file is deployed, and none is committed.
- Generate the agents API token once and use it on both sides:
  `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.

## Render: the Blueprint

`render.yaml` at the repo root defines the evidence service, the agents and Demo Bank, with their disks, health checks and every
public setting. In the Render dashboard: **New → Blueprint → this repo**. Render then asks once for each secret
(`sync: false`); paste them from your local `.env` files. After the first deploy:

1. Check that `https://taintzero-evidence.onrender.com/v1/attester` shows the signer in `ATTESTER_ADDRESS`.
2. Copy the agents' generated `API_TOKEN` to Vercel as `AGENTS_API_TOKEN`.
3. Create the Reclaim callback subscription for `https://taintzero-evidence.onrender.com/reclaim/callback`.

The sections below describe the same settings, for setting a service up by hand.

## Render: shared settings

The services are Bun workspaces that run TypeScript with `tsx`. For each one, create a **Web Service** from this repo
with:

| Setting | Value |
| --- | --- |
| Root directory | *(empty: the repo root, so workspaces resolve)* |
| Runtime | Node 22 or newer |
| Build command | `npm install -g bun && bun install --frozen-lockfile` |
| Health check path | `/health` (all three answer `{ "ok": true }`) |
| Instance type | An always-on instance. Free instances sleep after idle; the agents listen to HCS topics and must keep running |

## 1. Evidence service (`apps/evidence`)

- Start command: `cd apps/evidence && npx tsx src/index.ts`
- Environment (from `apps/evidence/.env.example`): `RECLAIM_ORG_SECRET`, `ATTESTER_PRIVATE_KEY` (**set it**: without
  it the signer changes on every deploy and the contracts stop trusting it), `ATTESTER_ID_SALT`,
  `ATTESTER_CHAIN_ID=296`, `ATTESTER_VERIFYING_CONTRACT`, `CORS_ORIGINS=https://<your-web>.vercel.app`,
  `DEMO_BANK_URL=https://taintzero-demo-bank.onrender.com`. Render sets `PORT`, and the service reads it.
- Reclaim calls `POST /reclaim/callback`, so the service must be public. Create a Reclaim callback subscription for
  `https://taintzero-evidence.onrender.com/reclaim/callback` (see `apps/evidence/README.md`).
- Proof sessions are saved to a JSON file. Attach a Render **Disk** at `/var/data` and set
  `EVIDENCE_DATA_FILE=/var/data/evidence.json`, or sessions in progress are lost on every deploy.
- Check that `GET /v1/attester` returns the signer that `ATTESTER_ADDRESS` in the agents' environment pins.

## 2. Demo Bank (`apps/demo-bank`)

- Start command: `cd apps/demo-bank && npx tsx src/index.ts`
- It reads Render's `PORT`. It must be public, because Reclaim's browser opens it for hold proofs. Use its URL as
  `DEMO_BANK_URL` above.

## 3. Agents (`apps/agents`)

- Start command: `cd apps/agents && npx tsx src/index.ts`
- Environment: everything in `apps/agents/.env.example`, plus:

| Variable | Value | Why |
| --- | --- | --- |
| `API_HOST` | `0.0.0.0` | Render routes traffic into the container |
| `API_PORT` | `10000` | Render's default port. The agents read `API_PORT`, not `PORT`, so make them match (or set `PORT` to the same value) |
| `API_TOKEN` | the token from above | Required once `API_HOST` isn't local: the API refuses to start without it |
| `EVIDENCE_URL` | `https://taintzero-evidence.onrender.com` | |
| `FRAUD_CHECK_URL` | `http://localhost:4300` | Vanguard's x402 fraud check runs in the same container; it isn't exposed |
| `AGENTS_DATA_FILE` | a path on a **persistent disk**, e.g. `/var/data/agents.sqlite` | The trades live in SQLite. Without a Render disk they are lost on every deploy |
| `ENS_ROOT` | `taintzero.eth` | Turns on ENS identities: the seller's agent accepts quotes only from verified insurer names, and `GET /ens` feeds `/agents/info`. Unset, ENS is off |
| `ENS_RPC_URL` | `https://ethereum-sepolia-rpc.publicnode.com` | Sepolia RPC for the ENS reads (this is the default) |

- Attach a Render **Disk** mounted at `/var/data`.
- Check that `GET https://taintzero-agents.onrender.com/health` returns `{ "ok": true }`. Every other route needs
  `Authorization: Bearer <API_TOKEN>`.

## 4. Web app (`apps/web`) on Vercel

Import the repo into Vercel with:

| Setting | Value |
| --- | --- |
| Root directory | `apps/web` |
| Framework preset | Next.js |
| Install command | `cd ../.. && bun install --frozen-lockfile` (Vercel detects `bun.lock` too) |
| Build command | `next build` (the default) |
| Node.js version | 22.x |

Environment variables (Production and Preview):

| Variable | Value |
| --- | --- |
| `AGENTS_API_URL` | `https://taintzero-agents.onrender.com` |
| `AGENTS_API_TOKEN` | the same token as the agents' `API_TOKEN`. **Server only: never prefix it with `NEXT_PUBLIC_`** |
| `NEXT_PUBLIC_PROJECT_ID` | Reown (WalletConnect) project ID. Required: the build fails without it |
| `HEDERA_JSON_RPC_URL`, `HEDERA_MIRROR_URL` | optional; the defaults are testnet |

The build checks these with `src/env.js`, so a missing or malformed value fails the deploy instead of failing at
runtime.

### What changes on Vercel

The `/api` routes run as serverless functions, and several instances may run at once. The read cache
(`src/server/memo.ts`), the rate limits, and the idempotency keys (`src/server/api.ts`) are in memory, so on Vercel
each instance has its own:

- A retried write that lands on a different instance isn't de-duplicated. The agents' own checks (one trade per
  proof, state conflicts → 409) still apply.
- Rate limits are per instance, so in practice they are looser.

This is fine for a demo. Before real traffic, move them to a shared store (e.g. Upstash Redis on Vercel). This is
recorded in `apps/web/AGENTS.md` under Known gaps.

## After deploying

1. Open `https://<web>.vercel.app/new`. The form loads its settings from `/api/trade-config`, which calls the agents
   and reads the contracts. If it shows "Trading is not available", the message says which part failed.
2. `GET https://<web>.vercel.app/api/agents` should list the three insurers. A `503 AGENTS_UNAVAILABLE` problem means
   the web app can't reach Render. A `502 UPSTREAM_MISCONFIGURED` means the two tokens don't match.
3. Each API response has an `X-Request-Id`. Find it in the Vercel function logs (one JSON line per request) to trace
   a failure.

## Rolling back

- Vercel: promote the previous deployment.
- Render: redeploy the previous commit. The SQLite file on the disk is kept.

Contracts and HCS topics are not part of a deploy, so a rollback never touches money on-chain.
