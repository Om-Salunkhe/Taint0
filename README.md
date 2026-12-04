<div align="center">

<img src="./assets/logo 4.png" alt="Taint Zero" width="110" />

# Taint Zero

### Per-trade freeze cover for crypto-to-INR P2P sellers

Actuarial freeze-risk pricing, instant upfront payouts, and automated lien recovery,
governed by on-chain multi-actor guardrails.

<br />

[![License](https://img.shields.io/github/license/Om-Salunkhe/Taint0?style=for-the-badge&color=2ea44f)](./LICENSE)
[![Stars](https://img.shields.io/github/stars/Om-Salunkhe/Taint0?style=for-the-badge&color=f5c542)](https://github.com/Om-Salunkhe/Taint0/stargazers)
[![Last commit](https://img.shields.io/github/last-commit/Om-Salunkhe/Taint0?style=for-the-badge)](https://github.com/Om-Salunkhe/Taint0/commits/main)
[![Issues](https://img.shields.io/github/issues/Om-Salunkhe/Taint0?style=for-the-badge)](https://github.com/Om-Salunkhe/Taint0/issues)

![Hedera](https://img.shields.io/badge/Hedera-Testnet-000000?style=flat-square&logo=hedera&logoColor=white)
![ENS](https://img.shields.io/badge/ENS-Identity-5298FF?style=flat-square)
![Reclaim](https://img.shields.io/badge/Reclaim-zkTLS-6C47FF?style=flat-square)
![x402](https://img.shields.io/badge/x402-Micropayments-0A0A0A?style=flat-square)
![Status](https://img.shields.io/badge/Status-Prototype-orange?style=flat-square)

[Live Demo](#links) &nbsp;•&nbsp; [Demo Video](#links) &nbsp;•&nbsp; [How It Works](#how-one-trade-works) &nbsp;•&nbsp; [Quick Start](#quick-start) &nbsp;•&nbsp; [Limitations](#limitations)

<br />

<img src="./assets/taintzero.png" alt="Taint Zero overview" />

</div>

---

## Table of Contents

- [Overview](#overview)
- [The Problem](#the-problem)
- [The Solution](#the-solution)
- [How One Trade Works](#how-one-trade-works)
- [The Underwriting Firm](#the-underwriting-firm)
- [Actuarial Pricing](#actuarial-pricing)
- [Security & Privacy by Design](#security--privacy-by-design)
- [Quick Start](#quick-start)
- [Limitations](#limitations)
- [Roadmap](#roadmap)
- [Links](#links)
- [License](#license)

---

## Overview

Indian P2P crypto sellers routinely have their bank accounts frozen **months after a sale**, when the buyer's rupees turn out to originate from a scam victim's account. Nobody verifies the buyer's money before the trade, nobody prices that risk, and sellers cannot afford to wait 3–6 months for police liens to clear.

**Taint Zero addresses both the _before_ and the _after_:**

| Stage                | What Taint Zero does                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Before the trade** | Verifies the buyer's bank provenance via zero-knowledge proofs, then prices freeze risk mathematically.                |
| **During the trade** | Holds the seller's USDC/USDT in smart escrow until the buyer's UPI payment is cryptographically matched on both sides. |
| **After a freeze**   | Pays the seller upfront within seconds, then pursues recovery of the frozen funds through subrogation.                 |

---

## The Problem

Crypto-to-INR P2P sellers carry hidden counterparty taint they have no way to verify:

- If a buyer's rupees passed through a mule or scam-victim account, the seller's bank can place a cybercell lien or freeze **months later**, often locking the **entire balance**.
- A single Binance P2P sale of 1,000 USDT led to three SBI holds totalling **₹2.19 lakh** (Sept–Oct 2026).
- RBI's draft rule (effective 1 April 2027) limits holds to the disputed amount, but sellers still lose access to that money for months and have only **20 days** to prove the source of funds.

> **The gap:** no protocol verifies buyer bank provenance pre-trade, prices counterparty freeze probability, or advances liquidity to sellers while liens are contested.

---

## The Solution

Taint Zero is an **Actuarial Risk-Pricing & Capital Recovery Engine** for fiat-leg P2P settlement, governed by separated on-chain powers.

1. **Buyer proves provenance.** Using [Reclaim](https://reclaimprotocol.org), the buyer proves from their own netbanking that the account is seasoned and legitimately funded, without exposing balances, account numbers, or raw statements.
2. **One governed firm prices the trade.** Three specialised agents (`Treasury`, `Actuary`, `Recovery`) share a single underwriting balance sheet under on-chain guardrails, buying x402 fraud intelligence only when a proof is ambiguous.
3. **Smart escrow protects settlement.** Funds release only when both sides' UPI payment proofs match.
4. **Upfront payout and recovery.** When a bank hold hits the trade's UTR, the seller proves it, the pool pays out immediately, and `Recovery` takes subrogation rights and files a 20-day RBI dispute dossier to win the money back.

Long term, Taint Zero is **embeddable risk infrastructure** for P2P exchanges, ramps, and OTC desks. This repository ships our own protected OTC desk as the first integration of the stack.

---

## How One Trade Works

<div align="center">
  <img src="./assets/howitworks.png" alt="How Taint Zero works" />
</div>

<br />

| Step                      | Actors                             | What happens                                                                                                                                                                                                             | What is verified                                           |
| ------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| **1. Bank Pass**          | Buyer, L0 Attester                 | Buyer runs `pass_sbi` via Reclaim. The attester checks balance seasoning, holder-name match, salary cadence, and burst inflows, then discards all raw bank data.                                                         | Reclaim proof → EIP-712 `PassAttestation` + `RiskFeatures` |
| **2. Gate & Price**       | `Treasury`, `Actuary`              | `Treasury` confirms live pool utilisation `U < 80%` and buys a `$0.01` x402 mule-intel check only when `salary == false`. `Actuary` computes the premium; quotes above **10%** are rejected.                             | On-chain guardrails + HCS trace                            |
| **3. Guarded Escrow**     | Seller, Bloxchain Account          | Routine policies (≤ ₹2,00,000) lock escrow and mint cover automatically. Oversized orders pause in **Review-Before-Settle** for human co-sign.                                                                           | `createPolicy()` + `lock()`                                |
| **4. UPI Settlement**     | Buyer, Seller, L0 Attester         | Buyer pays via UPI. Both sides submit Reclaim payment proofs (`upi_sent_sbi`, `upi_received_sbi`). A matching UTR, amount, day, and Proof 1 account releases the USDC.                                                   | `payment_match` → `release()`                              |
| **5. Hold & Subrogation** | Seller, `Recovery`, Human Guardian | Seller proves the hold (`hold_demo`). The pool pays upfront via `claim()`. `Recovery` builds the 20-day RBI evidence pack and calls `repay()` once the lien clears, or requests a 2-of-2 human co-sign for `writeOff()`. | `HoldAttestation` → `claim()` → `repay()` / `writeOff()`   |

---

## The Underwriting Firm

Taint Zero models a real institutional underwriter: **three AI agents with separated on-chain permissions govern one balance sheet**, while buyer and seller remain human counterparties interacting through deterministic contracts and zkTLS proofs.

| Actor              | Identity                 | Responsibility & permissions                                                                                                                                                                                                                             |
| ------------------ | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Treasury Gate**  | `treasury.taintzero.eth` | Reads live utilisation `U = Locked / TotalAssets` and enforces the 80% solvency stop-line. Skips paid x402 checks on verified salaried proofs to protect margin; triggers them on ambiguous accounts. **Cannot** mint policies or withdraw LP principal. |
| **Actuary Engine** | `actuary.taintzero.eth`  | Prices every quote from signed signals and live `U²`, rejects anything above the 10% on-chain cap, and autonomously binds routine policies ≤ ₹2,00,000. Oversized cover enters Review-Before-Settle.                                                     |
| **Recovery Desk**  | `recovery.taintzero.eth` | Listens for verified `HoldAttestation` proofs, executes upfront `claim()` payouts, compiles and hashes the 20-day RBI dossier on HCS, and routes recovered funds back via `repay()`. **Cannot** unilaterally call `writeOff()`.                          |
| **Human Guardian** | Multi-actor co-signer    | Co-signs oversized cover, emergency pool parameter changes, and permanent-loss `writeOff()` transactions before settlement.                                                                                                                              |

### Why multi-actor guardrails instead of one unchecked key?

- **On-chain enforcement.** Fee bounds (`0.1%–10%`), the pool stop-line (`U < 80%`), attestation `ecrecover` checks, and auto-approval ceilings live on-chain, so a compromised key or a bad LLM output cannot bypass risk limits.
- **Review-before-settle.** Routine underwriting settles in seconds with no friction; sensitive capital actions pause on-chain for human co-signature.
- **Cost-aware tool use.** `Treasury` visibly optimises unit economics by paying for fraud intelligence only when a profile is ambiguous.

---

## Actuarial Pricing

Every quote is derived from verified risk signals and live pool liquidity:

$$
\text{Premium Rate} = \underbrace{(PD \times LGD)}_{\text{Expected Loss}} + \underbrace{(r_{cap} \times U^2)}_{\text{Capital Lockup Cost}} + \underbrace{M_{base}}_{\text{Platform Margin}}
$$

| Component                     | Meaning                                                                                                                             |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Expected Loss** `PD × LGD`  | `PD` comes from attested signals (salary regularity, account seasoning, burst velocity). `LGD` is loss net of subrogation recovery. |
| **Capital Cost** `r_cap × U²` | A quadratic utilisation curve that protects pool solvency as locked collateral nears capacity.                                      |
| **Platform Margin** `M_base`  | Fixed net margin collected when cover is accepted.                                                                                  |

**Worked example: a 100 USDC (₹9,000) trade** with `r_cap = 1%` and `M_base = 0.25%`:

| Buyer profile      | Inputs                  | Calculation             |  Premium  | Outcome                     |
| ------------------ | ----------------------- | ----------------------- | :-------: | --------------------------- |
| **Clean salaried** | PD 0.5%, LGD 30%, U 20% | `0.15% + 0.04% + 0.25%` | **0.44%** | ✅ Auto-approved            |
| **Rented mule**    | PD 28%, LGD 50%         | `14.0% + 1.50%`         | **15.5%** | ❌ Declined (above 10% cap) |

---

## Security & Privacy by Design

- **Privacy by construction.** Raw bank data never leaves the L0 evidence service. Contracts verify EIP-712 `PassAttestation` and `HoldAttestation` signatures via `ecrecover`, and HCS topics carry only hashes and rounded numbers under 1 KB.
- **Replay and double-claim protection.** On-chain registries track used `utrHash` values, claimed `holdRefHash` references, active exposure, and 30-minute attestation expiries.
- **Separated powers.** No single agent or key can mint cover, release funds, and write off losses.

---

## Quick Start

**Prerequisites:** [Bun](https://bun.sh/)

```bash
# Install dependencies
bun install

# Launch the protected OTC desk
bun run dev:web
```

**Other scripts**

```bash
bun run build        # Production build
bun run start        # Start production server
bun run test         # Run tests
bun run typecheck    # Type-check the workspace

bun run dev:evidence    # L0 evidence service
bun run dev:demo-bank   # Labelled test bank
```

---

## Limitations

Taint Zero is an **early prototype**, and we want to be upfront about what it does and does not do.

- **It cannot stop a bank from freezing money.** It reduces freeze exposure by pricing out mule-like accounts, advances liquidity within seconds when a hold hits, and produces the 20-day evidence pack to contest the lien.
- **Regulatory scope.** Commercial insurance underwriting in India requires an **IRDAI licence** or a sandbox / licensed-partner arrangement.
- **Testnet only.** All on-chain activity targets Hedera Testnet.
- **Simulated rails.** Demo Bank simulates bank holds (`hold_demo`), the web desk simulates the UPI rail, and cover windows are shortened to minutes for live demos.

---

## Roadmap

| Phase         | Goal                                                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Prototype** | Deploy Bloxchain multi-actor Account contracts and migrate agents to `Treasury` / `Actuary` / `Recovery`, delivering a full live trade, hold payout, and `repay()` subrogation on testnet. |
| **Pilot**     | Invite-only small P2P trades (₹100–500) with real SBI / HDFC proofs.                                                                                                                       |
| **Next**      | Automated RBI 20-day reply workflow and an optional seller-side auto-cover policy bot.                                                                                                     |
| **Later**     | Embeddable risk-pricing, escrow, and recovery API/SDK for exchanges, ramps, and OTC desks.                                                                                                 |

---

## Links

- **Live demo:** _coming soon_
- **Demo video:** _coming soon_
- **Issues & feedback:** [GitHub Issues](https://github.com/Om-Salunkhe/Taint0/issues)

---

## License

Distributed under the terms in [LICENSE](./LICENSE).

<div align="center">
  <sub>Built for safer P2P settlement in India.</sub>
</div>
