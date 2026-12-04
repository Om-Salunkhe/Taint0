# Evidence service: instructions for coding agents

Read this before you integrate with, call, or change `apps/evidence`. [README.md](README.md) has the full API
reference and examples.

## What this folder is

`apps/evidence` is the Taint Zero **L0 evidence service**. It is a standalone Fastify HTTP service (port 4000) that
proves facts about a user's real Indian bank account with Reclaim AI verification sessions. It checks the verified
values against the trade rules and returns a signed **EIP-712 attestation** that a contract can check with `ecrecover`.

- It has no UI. Any frontend (the `apps/web` Next.js app, mobile, a bot) uses it only over HTTP.
- It is independent of the rest of the monorepo: no imports from other packages, and nothing else imports its code
  except the types in `src/types.ts`.
- It never returns or stores raw bank values (names, balances, descriptions, account numbers). Only yes/no rules,
  signed attestations and keyed hashes leave it.

## Integrating a UI (the usual task)

Don't change this service to integrate a UI. Call its API.

1. `GET /v1/checks` lists the proofs (`CheckInfo[]`). Use it for a picker.
2. `POST /v1/trades/:tradeId/proofs` with `{ check, amountInr, utr?, buyerName? }` returns `201` with an
   `EvidenceProof` that holds `verificationUrl`. Use your own trade ID. `amountInr` is fixed per trade, and a different
   amount gets `409 TRADE_AMOUNT_MISMATCH`.
3. Open `verificationUrl` for the user (new tab or redirect). They sign in to their bank on Reclaim's page. Reclaim's
   agent then reads the page for 1–3 minutes while the user sees only a progress card; the user can't click anything
   during that time.
4. Poll `GET /v1/proofs/:id?wait=25` until `status !== 'pending'`.
   - On `success`: show `pass` and each of `rules[]`, and use `attestation`.
   - On anything else: show `error.code` and offer to start a **new** proof. Never reuse a finished proof ID.
5. `GET /v1/trades/:tradeId` returns everything proven for the trade: `pass` (Proof 1) and `payment` (the
   both-sides UPI match).

Type every request and response with the shared types:

```ts
import type { CheckInfo, StartProofRequest, EvidenceProof, TradeEvidence, AttesterInfo, ApiError } from '@taintzero/evidence/types';
```

Points a UI must get right:
- Errors always have the shape `{ "error": { "code": string, "message"?: string } }`.
- Base URL: read it from config (for example `NEXT_PUBLIC_EVIDENCE_URL`, default `http://localhost:4000`). The
  service's `CORS_ORIGINS` must include the UI's origin.
- UTR: collect it in the UI form and send it as `utr`. It is optional; without it, the newest row with the trade
  amount is used.
- Expiry: an attestation is valid for 30 minutes (`statement.expiresAt`). After that, run the check again.
- Rules have three kinds:
  - `required` rules decide `pass`.
  - `risk` rules (account age) don't block; underwriters price them.
  - `bonus` rules (salary) are extra credit.
- Proof 2 (UPI) flow: after the buyer pays, the buyer runs `upi_sent_sbi` and the seller runs `upi_received_sbi`, on
  the same `tradeId` and `amountInr`. When both pass, `trade.payment` appears.

Contracts and verifiers get the signer address and the EIP-712 domain and types from `GET /v1/attester`. Check:
- `ecrecover` equals `signer`,
- `block.timestamp <= expiresAt`,
- the `tradeId`,
- `pass`.

## Checks and their status

| id | What it proves | Status |
| --- | --- | --- |
| `pass_sbi` | **Proof 1**, buyer: account number, holder name, lowest end-of-day balance over 14 days ≥ amount. Age is signed as `ageVerified` (risk). | Passed on real SBI |
| `upi_sent_sbi` | **Proof 2**, buyer: the UPI debit | Passed on real SBI |
| `upi_received_sbi` | **Proof 2**, seller: the UPI credit | Built; awaiting a seller SBI account to test |
| `details_sbi` | Buyer holder name (age attempt) | Name works; age not read |
| `age_email_sbi` | Account age from an old SBI email | Experimental: Gmail won't open in Reclaim's browser |
| `upi_received_icici` | Proof 2 seller on ICICI | Experimental: ICICI sign-in fails in Reclaim's browser |
| `hold_demo` | **Proof 3**, seller: an active hold naming the trade's UTR on the labelled Demo Bank (`apps/demo-bank`), signed as `HoldAttestation` | Built; needs `DEMO_BANK_URL` on a public URL |

`pass_sbi` also signs **risk numbers** (`RiskFeatures`: `balanceMultiple`, `burstSharePct`, `quietDays`) when the rows read
cover the 14-day window. Salary credits are left out of `burstSharePct`. They are a separate EIP-712 type with their own
types map (see `GET /v1/attester` → `riskFeatures`), checked only by the insurer agents; the `Attestation` type is
unchanged.

## Rules for changing this code

These rules come from failures on real bank accounts. Follow them exactly.

1. **Don't edit the prompts, data points or `loginUrls` in `src/checks.ts`.**
   - These came from many runs against real SBI accounts, and small wording changes break them. For example, dropping
     the "click View Accounts" fallback from the `pass_sbi` prompt made a real run fail with "data not found".
   - To try something new, add a new check beside the old ones. Don't modify a working one.
2. **Don't change the row parser in `src/parse.ts` without adding a test.**
   - It reads rows exactly as the agent copies them off the page, in any of these layouts: `date | description |
     amount | balance`, plain text with no `|`, no year, no Dr/Cr marker, or ICICI deposit/withdrawal columns.
3. **Verify every callback.** `src/callback.ts` must verify each result with `reclaim.results.receive` before anything
   is stored or evaluated.
   - Respond `503` only when `ResultVerificationError.retryable` is true. Respond `2xx` for everything else, including
     results that failed verification.
   - Keep the `receiveBound` session-binding workaround. AI-session proofs fail the client's own session check, so
     the binding is enforced manually instead.
4. **No raw bank values anywhere.** Don't put them in responses, logs, the store, rule notes or attestations. A rule
   note may describe the *shape* of a row (which parts parsed), never its values.
5. **Rules that keep proofs honest.** Each proof must be tied to its trade (the `tzTradeId` context) and fresh (within
   30 minutes of the session start). Account age stays a `risk` rule, not `required`, because YONO shows no opening
   date.
6. **The attestation format is a contract with the chain.** If you change `TYPES`, `DOMAIN` or the statement fields in
   `src/attester.ts`, update the contract and `src/types.ts` in the same change.
7. **No new dependencies or abstractions** unless a feature needs them. Use TypeScript ES modules with `.js` import
   suffixes, two-space indentation and semicolons.

## Secrets and local files

- `.env` holds `RECLAIM_ORG_SECRET`, `ATTESTER_PRIVATE_KEY` and `ATTESTER_ID_SALT`. Never print, log, commit or paste
  it. Write `RECLAIM_ORG_SECRET` with the Reclaim MCP tool `issue_org_token` (envFile `apps/evidence/.env`). See
  `.env.example` for every variable.
- Keep `ATTESTER_ID_SALT` and `ATTESTER_PRIVATE_KEY` fixed per environment. Changing them changes the buyer IDs and
  the signer address.
- `.data/` (the JSON store) and `*.log` are local-only and gitignored.

## Run and verify

```bash
cd apps/evidence
bun install          # or npm install
bun run dev          # http://localhost:4000 (reads .env if present)
bun run test         # offline: rules, signatures, API contract
bun run typecheck    # run after every change
```

Callbacks:
- Local development: forward Reclaim callbacks with the Reclaim MCP tool `proxy_callback_events` (port `4000`, path
  `/reclaim/callback`). It only runs while the MCP server runs.
- Deployed: create a callback subscription for `https://<host>/reclaim/callback`.

If a session finished on Reclaim's side (`status: success`) but the proof stays `pending` here, the callback hasn't
arrived yet. Re-run `proxy_callback_events`, or fetch the stored result with the client's `GetVerificationResult`
route and POST it to `/reclaim/callback`, where it is verified as usual.

## File map

| File | Role |
| --- | --- |
| `src/types.ts` | Public API types (the contract with UIs). Server-independent. |
| `src/api.ts` | `/v1` routes |
| `src/callback.ts` | Reclaim result intake: verify, then evaluate, sign and store |
| `src/checks.ts` | The proofs: prompts, data points, start URLs (**do not reword**) |
| `src/attester.ts` | Rules, keyed hashes, EIP-712 signing, both-sides UPI match |
| `src/parse.ts` | Parsers for bank rows, dates and amounts |
| `src/trades.ts`, `src/store.ts` | Per-trade results; JSON-file store (swap for a DB when running more than one instance) |
| `src/app.ts`, `src/index.ts`, `src/env.ts`, `src/reclaim.ts` | Server setup, CORS, error shape, settings, Reclaim client |
| `test/` | Offline tests; add one for every rule or parser change |
