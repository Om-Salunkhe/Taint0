# Evidence service (L0)

Proves facts about a user's real bank account with [Reclaim](https://reclaimprotocol.org) AI sessions. It checks the
verified values against the Taint Zero rules and signs the outcome as a short **EIP-712 attestation** that a
contract can check with `ecrecover`.

It is a standalone HTTP service. Any UI (web, mobile, bot) uses it through the API below, and it has no UI of its own.
It never returns or stores raw bank values (names, balances, descriptions, account numbers). Only yes/no rules,
signed attestations and keyed hashes leave it.

| Check | Proof | Party | Status |
| --- | --- | --- | --- |
| `pass_sbi` | **Proof 1**: account number, holder name, lowest end-of-day balance over 14 days ≥ trade amount, salary (bonus). Account age is signed as `ageVerified` (risk factor, not a gate). | buyer | working on real SBI |
| `upi_sent_sbi` | **Proof 2**: the UPI debit, by UTR or amount | buyer | working on real SBI |
| `upi_received_sbi` | **Proof 2**: the UPI credit, by UTR or amount | seller | built, same page as `upi_sent_sbi` |
| `details_sbi` | Holder name; tries an old statement row for age | buyer | working (age not yet read) |
| `age_email_sbi` | Account age from a 6+ month old DKIM-signed SBI email | buyer | experimental: Gmail doesn't open in the verification browser |
| `upi_received_icici` | Proof 2 seller on ICICI | seller | experimental: ICICI sign-in doesn't complete in the verification browser |
| `upi_received_kotak` | Proof 2 seller on Kotak net banking: the UPI credit, by UTR or amount | seller | experimental: not yet run on a real account |
| `hold_demo` | **Proof 3**: an active hold naming the trade's UTR, on the labelled Demo Bank test bank (`apps/demo-bank`); needs `utr` | seller | built; needs `DEMO_BANK_URL` on a public URL |

`pass_sbi` also signs rounded **risk numbers** when the rows cover 14 days: `balanceMultiple` (lowest balance ÷ trade
amount, rounded down to 0/1/2/5/10), `burstSharePct` (non-salary credits of the last 3 days as a share of today's
balance, steps of 10) and `quietDays` (days of the last 14 with no transaction). They are signed as
`RiskFeatures(string tradeId, bytes32 buyerId, uint8 balanceMultiple, uint8 burstSharePct, uint8 quietDays, uint64 attestedAt, uint64 expiresAt)`.
A passing `hold_demo` is signed as
`HoldAttestation(string tradeId, bytes32 holdRefHash, bytes32 utrHash, uint64 amountPaise, uint64 holdDate, uint64 attestedAt, uint64 expiresAt)`.
Both use the same signer and domain as `Attestation`; `GET /v1/attester` returns their types under `riskFeatures` and `hold`.
A passing `pass_sbi` started with `buyerWallet` and `sellerWallet` (`0x` addresses in the request body) is also
signed as a wallet pass,
`PassAttestation(string tradeId, address buyerWallet, address sellerWallet, bytes32 buyerId, bool salary, bool ageVerified, uint64 proofTimestamp, uint64 attestedAt, uint64 expiresAt)`,
returned as `walletPass` (types under `walletPass` in `GET /v1/attester`). PolicyManager accepts only this pass, for
the buyer wallet it names, and only from the seller it names. See [docs/CONTRACTS_V2.md](../../docs/CONTRACTS_V2.md).

When both UPI sides pass for a trade, the service also signs a `payment_match` attestation. That needs the same UTR,
the same amount and the same day on both sides, and the buyer's account must be the Proof 1 account.

## Run it

```bash
cd apps/evidence
bun install            # or npm install
cp .env.example .env   # then fill it (below)
bun run dev            # http://localhost:4000
bun run test           # rules + API contract, offline
bun run typecheck
```

`.env` holds secrets. Never commit, print or paste it.

- `RECLAIM_ORG_SECRET`: write it with the Reclaim MCP tool `issue_org_token` (envFile `apps/evidence/.env`), not by hand.
- `ATTESTER_PRIVATE_KEY`: the attester's secp256k1 key. Without it, a throwaway key is used and the signer changes on every restart.
- `ATTESTER_ID_SALT`: a long random string. Buyer IDs and UTR hashes are HMACs with this salt. Keep it fixed, or IDs change.
- `ATTESTER_CHAIN_ID` (296 = Hedera testnet), `ATTESTER_VERIFYING_CONTRACT`: the EIP-712 domain. They must match the contract.
- `CORS_ORIGINS`: comma-separated origins of the UIs, for example `http://localhost:3000`. `*` allows any origin.
- `RECLAIM_ORG_ETH_PRIVATE_KEY`: only if the Reclaim org has a key pair (encrypted results).

**Callbacks.** Reclaim posts results to `POST /reclaim/callback`.
- Locally, forward them with the Reclaim MCP tool `proxy_callback_events` (port `4000`, path `/reclaim/callback`).
- Deployed, create a callback subscription for `https://<host>/reclaim/callback`.

## API

Base URL `http://localhost:4000`. JSON in and out. Every error is `{ "error": { "code": "...", "message"?: "..." } }`.
Types for all bodies are in [`src/types.ts`](src/types.ts):

```ts
import type { EvidenceProof, TradeEvidence, CheckInfo } from '@taintzero/evidence/types';
```

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/checks` | The checks above (`CheckInfo[]`), for a picker |
| `POST` | `/v1/trades/:tradeId/proofs` | Start a proof → `201 EvidenceProof` with `verificationUrl` |
| `GET` | `/v1/proofs/:id?wait=0..30` | Proof status; `wait` long-polls up to N seconds for a change |
| `GET` | `/v1/trades/:tradeId` | Everything proven for the trade (`TradeEvidence`) |
| `GET` | `/v1/attester` | Signer address + EIP-712 domain and types, for verifiers |
| `GET` | `/health` | `{ ok: true }` |

`tradeId`: letters, digits, `-` and `_`, up to 64 characters. It is the UI's own trade ID and is bound into every proof.

### The flow

```ts
const API = 'http://localhost:4000';

// 1. Start a proof for a trade. amountInr is fixed per trade (409 TRADE_AMOUNT_MISMATCH otherwise).
const proof: EvidenceProof = await fetch(`${API}/v1/trades/trade-42/proofs`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ check: 'pass_sbi', amountInr: 5000, buyerName: 'Asha Rao' }),
}).then((r) => r.json());

// 2. Send the user to Reclaim. They sign in to YONO SBI there; the agent reads the page (about 1–3 minutes).
window.open(proof.verificationUrl);

// 3. Poll until it settles.
let p = proof;
while (p.status === 'pending') {
  p = await fetch(`${API}/v1/proofs/${p.id}?wait=25`).then((r) => r.json());
}
// p.status: 'success' | 'rejected' | 'error' | 'cancelled' | 'expired'
// On success: p.pass (all required rules), p.rules (show these), p.attestation (send to the contract)

// 4. Read the trade any time.
const trade: TradeEvidence = await fetch(`${API}/v1/trades/trade-42`).then((r) => r.json());
// trade.pass        → Proof 1 { pass, ageVerified, salary, attestation }
// trade.payment     → UPI match { pass, rules, attestation }, once the seller's side passed
```

For Proof 2, after the buyer pays:
- The seller starts `upi_received_sbi` or `upi_received_kotak` on the trade's `tradeId` and `amountInr`. That alone can
  make the match: the credit has the trade amount, and the row's sender name is the Proof 1 holder name (keyed hashes;
  "ASHA R" and "ASHARAO" count for Asha Rao, "ASHA" alone doesn't). A UTR pays for one trade only.
- The buyer may also run `upi_sent_sbi`. With both sides, they must agree on UTR, amount and day, and the debit must
  come from the Proof 1 account; the sender name is then informational.
- Send `utr` if the user typed it in your UI. It is optional, and without it the newest row with the amount is used.

### What the UI should show

- `p.rules`: each has `rule`, `pass`, `kind` and an optional `note`.
  - `required` rules decide `pass`.
  - `risk` rules are priced by underwriters (for example account age).
  - `bonus` rules are extra credit (salary).
  - Notes never contain bank values.
- `status !== 'success'`: show `p.error.code` and offer to start a **new** proof. Don't retry the same ID.
- Proofs are valid for 30 minutes: `attestation.statement.expiresAt`. After that, run the check again.

### Attestation (EIP-712)

```
domain  { name: "TaintZero Attester", version: "1", chainId: 296, verifyingContract? }
Attestation(string tradeId, string check, bool pass, bytes32 buyerId, bytes32 utrHash,
            bool salary, bool ageVerified, uint64 proofTimestamp, uint64 attestedAt, uint64 expiresAt)
```

- `buyerId`: HMAC of the account number. It is one per bank account, stable across trades, and can't be reversed.
- `utrHash`: HMAC of the UTR, for a used-UTR registry.
- On-chain, check `ecrecover(hash, signature) == signer`, `block.timestamp <= expiresAt`, the trade ID and `pass`.
- Off-chain, `ethers.verifyTypedData(domain, types, statement, signature)` must equal `GET /v1/attester`'s `signer`.

## How it works

```
UI ──POST /v1/trades/:id/proofs──▶ evidence ──CreateAiVerificationSession──▶ Reclaim
UI ──opens verificationUrl──▶ user signs in to the bank; Reclaim's agent reads the page and proves it
Reclaim ──POST /reclaim/callback──▶ evidence: verify (results.receive) → rules → sign → store
UI ──GET /v1/proofs/:id, /v1/trades/:id──▶ rules + attestation
```

| File | Role |
| --- | --- |
| `src/checks.ts` | The prompts and data points per check. They are tuned on real YONO: start on the account page, ask for rows as shown. |
| `src/attester.ts` | The rules, keyed hashes, EIP-712 signing, and the both-sides UPI match |
| `src/parse.ts` | Parses bank rows (dates, amounts, Dr/Cr, balances) in the layouts SBI and ICICI show |
| `src/callback.ts` | Verifies every Reclaim result before anything is stored; 503 only when a retry can help |
| `src/store.ts` | JSON-file store (`.data/`). Replace it with a database for more than one instance. |
| `src/api.ts`, `src/app.ts` | HTTP API, CORS and the error shape |

### Known limits

- **Banks.** Only SBI (YONO web) works end to end. ICICI sign-in and Gmail don't complete in Reclaim's verification browser.
- **Account age.** YONO shows no opening date, so `pass_sbi` signs `ageVerified: false` unless the page shows one.
- **Statement depth.** The agent reads the first page of transactions (up to 15 rows). It doesn't use date pickers.
  - If more than 15 rows fall inside 14 days, the balance rule fails with "More rows than were read".
- **Timing.** Bank tables show dates only, so the 30-minute freshness rule is applied to the proof time.
  - The payment row itself must be dated today or yesterday.
- **Store.** The store is one JSON file for one instance.
