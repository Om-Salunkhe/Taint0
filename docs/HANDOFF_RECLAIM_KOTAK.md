# Handoff: run Taint Zero end to end, Reclaim setup, and adding Kotak

For Om (and Om's Claude). Read this first, then [RUN_LOCAL.md](RUN_LOCAL.md) for the plain run commands and
[apps/evidence/AGENTS.md](../apps/evidence/AGENTS.md) before touching any bank check.

Status on 2026-12-05:

- Contracts v3 are live on Hedera testnet; `master` has them, the agents moved to v3, and the web app reads both.
- A full local run reached the buyer's bank check (Reclaim session created, callbacks arrived). It stopped there
  because Devang's network was too slow; nothing after the bank check has been run on v3 yet.
- Only **SBI** is proven, and only on one person's account. Seller-side SBI and every other bank are unproven.

---

## 1. Give your Claude the Reclaim tools

Reclaim ships a Claude Code plugin that bundles the Reclaim MCP server (sessions, callbacks, org tokens, provider
capture, diagnostics). With it your Claude can do everything Devang's did.

In a terminal:

```powershell
claude plugin marketplace add reclaimprotocol/developer-tools
claude plugin install reclaim@reclaim
```

(or inside Claude Code: `/plugin marketplace add reclaimprotocol/developer-tools`, then `/plugin install reclaim@reclaim`).
Restart Claude Code, then ask Claude to call `get_me`; if it returns 401 it will sign you in (`reclaim_authenticate`).

The tools you will use most:

| Tool | What for |
| --- | --- |
| `get_me`, `list_orgs` | Check you are signed in and which org you are in |
| `issue_org_token` (envFile `apps/evidence/.env`) | Writes `RECLAIM_ORG_SECRET` into the evidence `.env` without showing it |
| `proxy_callback_events` (port `4000`, path `/reclaim/callback`) | Delivers results to your local evidence service. Lives only while that Claude session runs; call it again after a restart |
| `create_org_callback_subscription` | A webhook to a public URL (tunnel or deployed host) instead of the proxy |
| `get_verification_session` | Status, expiry and **`sandboxLimits.verificationsRemaining`** for a session |
| `list_org_verification_sessions`, `list_verification_events`, `get_verification_result` | Diagnose a session that failed or stayed pending |
| `how_it_works` | Reclaim's own guide, by topic (`ai-sessions` is the one we use) |

Our proofs are **AI verification sessions** (no provider): the evidence service sends a prompt, data points and
`loginUrls`; the user signs in on Reclaim's page; Reclaim's browser agent reads the page and returns the values; the
evidence service verifies the result and signs an EIP-712 attestation. See `apps/evidence/src/checks.ts`.

### Which Reclaim org

You have 25 verifications; Devang's org has about 5 left (sandbox, reset 2027-01-01). Use **your own org**:

1. Ask Claude: "call `issue_org_token` for my org with envFile `apps/evidence/.env`". It replaces
   `RECLAIM_ORG_SECRET` there (the `.env.om-agents` copy from Devang holds Devang's org key; overwrite it).
2. Keep `ATTESTER_PRIVATE_KEY`, `ATTESTER_ID_SALT`, `ATTESTER_CHAIN_ID`, `ATTESTER_VERIFYING_CONTRACT` exactly as in
   `.env.om-agents`. The contracts pin that attester address (`0xbd1B…0Ca6`); a different key makes every proof
   useless on-chain.
3. Each session start costs one verification, even if nobody signs in. A full trade costs **three**: `pass_sbi`
   (buyer), `upi_sent_sbi` (buyer), `upi_received_sbi` (seller). Check `verificationsRemaining` before each run.

---

## 2. Env files (never commit, print or paste them)

| File | What it needs |
| --- | --- |
| `apps/evidence/.env` | `RECLAIM_ORG_SECRET` (your org, via `issue_org_token`), the attester keys from `.env.om-agents`, `PORT=4000`, `CORS_ORIGINS` incl. `http://localhost:3000` |
| `apps/agents/.env` | Everything in `apps/agents/.env.example`. Must point at **v3**: `POLICY_MANAGER_ADDRESS`, `ESCROW_ADDRESS`, `BUYER_LOCK_ADDRESS`, three pool addresses = `packages/contracts/deployments/hedera-testnet.json`. Plus `OPENAI_API_KEY` (the agents crash at startup without it), OpenAI model names in `INSURER_MODEL`/`RECOVERY_MODEL`, and `SELLER_UPI_ID` (else no payment QR) |
| `apps/web/.env` | Copy of `apps/web/.env.example` with `NEXT_PUBLIC_PROJECT_ID` (Reown) |

Things that bit us on Devang's machine:

- His `apps/agents/.env` still had **v2 addresses** and no `BUYER_LOCK_ADDRESS`. Check yours against the deployment
  file.
- Starting the web app with `SKIP_ENV_VALIDATION=1` also drops the default `AGENTS_API_URL`, so every page says
  "agents service is not available" even though the agents run. Use a real `apps/web/.env` instead.
- Your old webhook subscription points at a trycloudflare URL that dies when cloudflared restarts. Either update it
  (you are a member of Devang's org once you accept the invite) or just use `proxy_callback_events` on your own org.

---

## 3. Run it

From the repo root, one terminal each (logs to files so Claude can read them):

```powershell
git checkout master; git pull; bun install
bun run dev:evidence *> evidence.log     # wait for "Server listening at http://127.0.0.1:4000"
bun run dev:agents   *> agents.log       # wait for "[api] http://127.0.0.1:4200" and "contracts set"
bun run dev:web      *> web.log          # http://localhost:3000
```

Then ask Claude: "run `proxy_callback_events` with port 4000 and path /reclaim/callback".

Quick health checks: `http://localhost:4000/v1/checks` lists the checks, `http://localhost:4200/config` answers 200,
`http://localhost:3000/api/agents` answers 200.

### One protected trade

1. `/new` → Sell USDC → amount (seller has 20 USDC; pools allow up to 100 per trade), price, 7 days → **Open
   protected trade**. The trade room opens at "Waiting for the buyer's bank check".
2. Buyer clicks **Open the bank check** and signs in to SBI on Reclaim's page. Then hands off: the agent reads for
   1–3 minutes. ("Pending Approval" on the card only means the session hasn't started; nobody approves anything.)
3. Result arrives (the trade room moves past the bank check; `agents.log` shows the buyer's next step) → insurers quote → seller's agent buys cover →
   `createPolicy` and `Escrow.lock` on Hedera.
4. Buyer pays by UPI (QR from `SELLER_UPI_ID`), buyer and seller each run their payment proof → `Escrow.release`
   (buyer gets the amount minus the buyer lock; BuyerLock keeps the lock).

If a session shows `success` on Reclaim but the proof stays pending, the callback didn't arrive: re-run
`proxy_callback_events`, or ask Claude to fetch it with `get_verification_result` and POST it to `/reclaim/callback`.

A Reclaim session expires 30 minutes after it starts. Restarting the evidence service or the agents loses in-flight
state: start a new trade, don't retry the old one.

---

## 4. What we learned about banks in Reclaim (read before any new bank)

These cost many runs on real SBI. They apply to Kotak too.

1. **The agent reads only the first page after sign-in, and stops about 3 minutes in.** It does not reliably click
   through menus, tabs or date pickers. SBI only worked once `loginUrls` was the **deep link to the transactions
   page** (`yonoretail.sbi.bank.in/home/landingPage/manageRelationship/transactionAccounts`): after sign-in YONO
   returns there and the agent copies the table.
2. **One required data point** (the account number), everything else optional. A partial read then still gives a
   proof instead of a failed session.
3. **Ask for rows "as shown"** (`row_1` … `row_n`, one per table row: date, description, amount, balance). The
   attester parses and computes (min end-of-day balance, UTR match). Never ask the agent to compute.
4. **Never edit a working check.** Add a new check next to it. Rewording the SBI prompt once broke it.
5. **Sign-in can be blocked by the bank.** ICICI failed 3/3: Reclaim's browser opened, but sign-in never completed
   (QR and user ID both). Gmail also refuses to open there. That is not fixable in our code.
6. SBI's own APIs encrypt their responses, so a classic Reclaim HTTP provider can't prove SBI data; AI sessions
   (page-attested) are the only route. Expect the same at other banks.
7. The user can't click during the run; they only see a progress card.
8. No raw bank values anywhere: not in chat, logs, files, HCS or memory. Rule notes may describe a row's *shape*,
   never its values.

---

## 5. Adding Kotak

Goal: a second bank, so a second person (buyer or seller) can trade. Needs someone with **Kotak net banking** who
signs in themselves during the runs. Budget: about 4 verifications for discovery, then 3 per full trade.

### Step 1: will Kotak sign in inside Reclaim's browser? (1 verification)

This is the ICICI failure mode, and it decides everything. Add an experimental check with Kotak's normal net-banking
login page as `loginUrls` (confirm the exact URL in a normal browser first; it starts at `netbanking.kotak.com`)
and a simple prompt that copies the account number and the first rows of the home page.

- Sign-in completes and something comes back → go on.
- Browser opens but sign-in never completes / "connection lost" → Kotak is out like ICICI. Stop and pick another
  bank, or have the second person open an SBI account.

### Step 2: find the deep link (no verification)

The Kotak holder signs in on a normal browser, opens the savings account's **recent transactions / statement** page,
and copies the URL from the address bar (the URL only, no screenshot of values). That URL becomes `loginUrls`. If
the page needs clicks (tabs, date range) to show rows, note which, but prefer a URL that shows rows on load.

### Step 3: the checks (code)

In `apps/evidence/src/checks.ts`, add beside the SBI ones (copy the SBI structure; don't touch SBI):

| New check | Copy of | Party |
| --- | --- | --- |
| `pass_kotak` | `pass_sbi` (15 rows, account number required, holder name optional) | buyer |
| `upi_sent_kotak` | `upi_sent_sbi` (5 rows) | buyer |
| `upi_received_kotak` | `upi_received_sbi` (5 rows) | seller |

Prompt pattern that works: "Verify my Kotak savings account on Kotak net banking. After sign-in the page lists
transactions newest first. Copy what that page shows. Do not download anything." Start with `status:
'experimental'`.

Then the places that name the SBI checks today (all must learn the Kotak ids):

| File | What to change |
| --- | --- |
| `apps/evidence/src/types.ts` (`CheckId`, `bank: 'SBI' \| 'ICICI' \| 'DEMO'`) | Add the three ids and `'KOTAK'` |
| `apps/evidence/src/trades.ts:8,23,25,31` | `SELLER_UPI` gets `upi_received_kotak`; the buyer UPI side and the pass (`t.results.pass_sbi`) must accept either bank's check |
| `apps/evidence/src/attester.ts:237,391` | Risk numbers and the wallet pass are only made for `check === 'pass_sbi'`; make them work for `pass_kotak` |
| `apps/evidence/src/parse.ts` | Only if Kotak's rows don't parse (run 1 tells you, from the values-free row "shape" notes). Add a test for any change |
| `apps/agents/src/evidence.ts:106,125` | Accepts only `pass_sbi` attestations |
| `apps/agents/src/buyer.ts:148,248`, `seller.ts:472`, `matching.ts:178` | Hard-code `pass_sbi` / `upi_sent_sbi` / `upi_received_sbi`; they need the user's bank (a field on the trade, from the form) |
| `apps/web` trade form + `TradeSteps.tsx:148` | Let the user pick the bank; label the proof by its check |
| `apps/evidence/test/` | Offline tests for the new checks |

Keep the attestation format (`TYPES` in `attester.ts`) unchanged: the `check` is already a field, so the contracts
need no redeploy.

### Step 4: real runs (3 verifications)

1. `pass_kotak` on a test trade, called directly:
   `POST http://localhost:4000/v1/trades/kotak-test-1/proofs` with `{ "check": "pass_kotak", "amountInr": 100 }`,
   open the returned `verificationUrl`, poll `GET /v1/proofs/<id>?wait=25`. Look at `rules[]` and the row-shape
   notes, never at values.
2. If rows came back but didn't parse: fix the parser with a test, no new run needed to test the parser.
3. Then one real UPI payment and `upi_sent_kotak` / `upi_received_kotak` on the same trade.

When `pass_kotak` passes, flip its status to `working` and record the result in `apps/evidence/AGENTS.md` (the checks
table), the same way SBI's runs are recorded.

---

## 6. Open problems (where to improve)

| Problem | Why it matters |
| --- | --- |
| One bank, one person proven | The demo needs two different people. Seller-side `upi_received_sbi` has never run on a real second account |
| Sandbox quota | ~3 verifications per trade. Ask Reclaim for more, or move the org out of sandbox, before demo day |
| Late callbacks | A result once stayed pending ~5 minutes; the trade's timing windows can expire meanwhile |
| Tunnel URLs change | Deploying evidence (Render, see `docs/DEPLOYMENT.md`) with a fixed callback subscription removes this |
| `receiveBound` workaround in `callback.ts` | AI-session proofs fail the client's own session check; not reported to Reclaim yet, may break on an SDK update |
| Hedera testnet timeouts | On a slow network the agents log `[bus] ... timeout` and `margin withdrawal failed`; trade steps stall |
| One buyer key, one seller key | No per-user accounts yet, so Kotak for a second person also needs accounts in the agents |
| Account age | YONO shows no opening date; age is a priced risk factor, not proven |
| Buyer-lock forfeit | Contracts support it; the recovery agent never calls `openReview` / `proposeForfeit` yet |

---

## 7. Prompt to give your Claude

> Read `docs/HANDOFF_RECLAIM_KOTAK.md`, `docs/RUN_LOCAL.md`, `AGENTS.md` and `apps/evidence/AGENTS.md`. Check my
> env files against section 2 without printing any values. Start evidence, agents and web in the background with
> logs, run `proxy_callback_events` (port 4000, `/reclaim/callback`), and tell me `verificationsRemaining` before
> starting any Reclaim session. Then add the Kotak checks from section 5 next to the SBI ones without changing any
> SBI check, and stop before each real Reclaim run so I can sign in.
