<div align="center">

<img src="./assets/logo 4.png" alt="Taint Zero" width="110" />

# Taint Zero

### Per-trade freeze cover for crypto-to-INR P2P sellers

Three insurer agents compete to price each trade's freeze risk,
and smart contracts hold the money and enforce the limits.

<br />

[![License](https://img.shields.io/github/license/Om-Salunkhe/Taint0?style=for-the-badge&color=2ea44f)](./LICENSE)
[![Stars](https://img.shields.io/github/stars/Om-Salunkhe/Taint0?style=for-the-badge&color=f5c542)](https://github.com/Om-Salunkhe/Taint0/stargazers)
[![Last commit](https://img.shields.io/github/last-commit/Om-Salunkhe/Taint0?style=for-the-badge)](https://github.com/Om-Salunkhe/Taint0/commits/master)
[![Issues](https://img.shields.io/github/issues/Om-Salunkhe/Taint0?style=for-the-badge)](https://github.com/Om-Salunkhe/Taint0/issues)

![Hedera](https://img.shields.io/badge/Hedera-Testnet-000000?style=flat-square&logo=hedera&logoColor=white)
![ENS](https://img.shields.io/badge/ENS-Identity-5298FF?style=flat-square)
![Reclaim](https://img.shields.io/badge/Reclaim-zkTLS-6C47FF?style=flat-square)
![x402](https://img.shields.io/badge/x402-Micropayments-0A0A0A?style=flat-square)
![Status](https://img.shields.io/badge/Status-Prototype-orange?style=flat-square)

[Status](#status) &nbsp;•&nbsp; [How It Works](#how-one-trade-works) &nbsp;•&nbsp; [The Insurers](#the-insurers) &nbsp;•&nbsp; [Quick Start](#quick-start) &nbsp;•&nbsp; [Limitations](#limitations)

</div>

---

## Table of Contents

- [Overview](#overview)
- [The Problem](#the-problem)
- [The Solution](#the-solution)
- [How One Trade Works](#how-one-trade-works)
- [The Insurers](#the-insurers)
- [Actuarial Pricing](#actuarial-pricing)
- [Security & Privacy by Design](#security--privacy-by-design)
- [Status](#status)
- [Quick Start](#quick-start)
- [Limitations](#limitations)
- [Roadmap](#roadmap)
- [Links](#links)
- [License](#license)

---

## Overview

Indian P2P crypto sellers can have their bank accounts frozen **months after a sale**, when the buyer's rupees turn out to come from a scam victim's account. Nobody checks the buyer's money before the trade, nobody prices that risk, and sellers cannot easily wait months for a police lien to clear.

**Taint Zero addresses both the _before_ and the _after_:**

| Stage                | What Taint Zero does                                                                                      |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| **Before the trade** | The buyer proves facts about their bank account with Reclaim. Three insurers price the risk from them.    |
| **During the trade** | Escrow holds the seller's USDC until both sides' UPI payment proofs match.                                |
| **After a freeze**   | The insurers' pools pay the seller. The seller repays if the bank releases the money.                     |

---

## The Problem

Crypto-to-INR P2P sellers carry hidden counterparty taint they have no way to verify:

- If a buyer's rupees passed through a mule or scam-victim account, the seller's bank can place a cybercell lien or freeze **months later**, often locking the **entire balance**.
- A single Binance P2P sale of 1,000 USDT led to three SBI holds totalling **₹2.19 lakh** (Sept–Oct 2026).
- RBI's draft rule (effective 1 April 2027) limits holds to the disputed amount, but sellers still lose access to that money for months and have only **20 days** to prove the source of funds.

> **The gap:** the seller cannot check the buyer's money before the trade, cannot buy cover for that one trade, and has nothing to fall back on while a lien is contested.

---

## The Solution

Taint Zero is per-trade freeze cover for the rupee leg of a P2P sale.

1. **The buyer proves their account.** Using [Reclaim](https://reclaimprotocol.org), the buyer proves facts from their own netbanking. Balances, account numbers and statements are not published.
2. **Three insurers compete.** `Sentinel`, `Vanguard` and `Alpha` each run their own pool and their own view of risk, and each posts a menu of cover levels and fees with a reason.
3. **The seller picks cover.** The seller agent takes the cheapest offers that fill the cover. One policy can be shared by several insurers.
4. **Escrow protects settlement.** USDC is released to the buyer only when both sides' UPI payment proofs match.
5. **A proven hold pays out.** The pools pay the smaller of the amount held and the cover. That payout is a debt the seller repays if the bank releases the money.

Long term, Taint Zero is meant to be **embeddable risk infrastructure** for P2P exchanges, ramps and OTC desks.

---

## How One Trade Works

```mermaid
flowchart LR
    Bank["Buyer's and seller's bank"] -->|Reclaim proofs| Evidence["Evidence service"]
    Evidence -->|signed attestations| Agents["Buyer and seller agents"]
    Insurers["Sentinel · Vanguard · Alpha"] -->|signed quotes| Agents
    Agents -->|policy, escrow, claim| Contracts["PolicyManager · Escrow · 3 InsurancePools<br/>Hedera testnet"]
    Recovery["Recovery agent"] -->|proposes write-off| Contracts
```

| Step            | Who                             | What happens                                                                                                                                                     | On-chain                        |
| --------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| **1. Bank pass**  | Buyer, evidence service         | The buyer runs `pass_sbi`. The service signs a wallet pass naming the buyer and the seller, plus rounded risk numbers.                                          | None yet                        |
| **2. Quotes**     | Sentinel, Vanguard, Alpha       | Each posts a signed menu (80%, 100% or 150% cover) or a refusal within 30 seconds.                                                                              | None yet                        |
| **3. Cover**      | Seller agent                    | Picks a cover level and offers, pays the fees and locks the USDC with a 30-minute payment deadline.                                                             | `createPolicy()` + `lock()`     |
| **4. Payment**    | Buyer, seller, evidence service | The buyer pays by UPI and both sides prove it. A match releases the USDC. On a failed match the buyer can refund early; with no release, the trade can expire.  | `release()`, `refundOnMismatch()`, `expire()` |
| **5. Hold**       | Seller                          | The seller proves a bank hold on that UPI reference (`hold_demo`). The pools pay by share.                                                                      | `claim()`                       |
| **6. Recovery**   | Recovery agent, seller, team    | The recovery agent builds the evidence pack and drafts the reply. The seller repays if the hold lifts; otherwise a write-off is proposed and the team confirms. | `repay()`, `writeOff()` + `confirmWriteOff()` |

A policy with no claim can be closed 3 days after its cover period ends, which frees the insurers' cover.

### The seller's cover rule

1. Take the cheapest full 100% cover.
2. Upgrade to 150% when it costs at most 10 basis points more.
3. Take 150% when nobody fills 100%.
4. Take 80% only when nothing else is fully covered.
5. Otherwise decline the trade.

Cover above 100% pays only for money held beyond the trade amount, and a claim never pays more than the bank held.

---

## The Insurers

| Setting                  | Sentinel (careful) | Vanguard (balanced)    | Alpha (bold)                                  |
| ------------------------ | ------------------ | ---------------------- | --------------------------------------------- |
| **Name**                 | `sentinel.taintzero.eth` | `vanguard.taintzero.eth` | `alpha.taintzero.eth`                    |
| **Risk groups covered**  | A                  | A, B, C                | A, B, C, D                                    |
| **View of risk (× PD)**  | 1.0                | 1.0                    | 0.8                                           |
| **Pool-use charge**      | 2%                 | 1%                     | 0.5%                                          |
| **Margin**               | 0.10%              | 0.20%                  | 0.05%                                         |
| **Model may move rate**  | ±10%               | ±20%                   | ±30%                                          |
| **Stops quoting above**  | 60% pool use       | 75% pool use           | 85% pool use                                  |
| **Outside data**         | None               | Sells its fraud check  | Buys it over x402 when no salary is shown     |

| Risk group               | What the signed proof shows                                                 | Starting PD |
| ------------------------ | --------------------------------------------------------------------------- | :---------: |
| **A. Salaried**          | A salary credit and no sudden incoming money                                |    0.4%     |
| **B. Settled**           | No salary; lowest balance at least 2× the trade; no sudden incoming money   |    1.5%     |
| **C. Thin**              | Lowest balance 1–2× the trade; no sudden incoming money                     |     4%      |
| **D. Rented-mule pattern** | Half or more of the balance arrived in the last 3 days, after 10+ quiet days |    25%      |

The insurers use a model (OpenAI's GPT-6 Luna) to move a price inside its band and give a reason. Code checks every offer before it is signed. The buyer and seller agents follow fixed rules with no model, and the recovery agent uses one to judge timing and write letters.

---

## Actuarial Pricing

Every insurer starts from the same formula, with its own settings:

$$
\text{Fee rate} = \underbrace{PD \times \big(LGD \times \min(m, 1) + E \times \max(m - 1, 0)\big)}_{\text{Expected loss}} + \underbrace{r_{cap} \times U^2 \times m}_{\text{Cost of pool use}} + \underbrace{M}_{\text{Margin}}
$$

| Symbol    | Meaning                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------- |
| `PD`      | Chance the trade ends in a paid claim, from the risk group and the insurer's own record.                      |
| `LGD`     | Share of a payout never recovered. 50% to start.                                                              |
| `m`       | Cover level as a multiple of the trade: 0.8, 1 or 1.5.                                                        |
| `E`       | Share of cover above 100% never recovered. 15% to start (0.6 chance of a larger hold × 0.25 never recovered). |
| `U`       | Share of the insurer's pool already promised to open policies, read live.                                     |
| `r_cap`   | How fast the price rises as the pool fills.                                                                   |
| `M`       | The insurer's margin.                                                                                         |

Fees are a share of the trade amount. A fee below 0.1% is raised to that floor, and an offer above 10% is dropped.

**Worked example: starting rates for 100% cover, with 20% of each pool in use**

| Buyer's group              | Sentinel | Vanguard             | Alpha                                   |
| -------------------------- | :------: | :------------------: | :-------------------------------------: |
| **A. Salaried**            |  0.38%   |        0.44%         |                  0.23%                  |
| **B. Settled**             | Refuses  |        0.99%         |                  0.67%                  |
| **C. Thin**                | Refuses  |        2.24%         |                  1.67%                  |
| **D. Rented-mule pattern** | Refuses  | Refuses, flags buyer | 10.07% (over the cap; checks for fraud) |

For Sentinel and a salaried buyer: `0.4% × 50% + 2% × 0.2² + 0.10% = 0.38%`. On a ₹500 trade, Sentinel's rates are ₹1.62 for 80% cover, ₹1.90 for 100% and ₹2.25 for 150%.

Each insurer updates `PD` per group after every closed policy: `PD = (claims + 20 × PD_start) / (policies + 20)`.

---

## Security & Privacy by Design

- **Privacy.** The evidence service never returns or stores raw bank values. It outputs yes/no rules, rounded risk numbers, keyed hashes and EIP-712 signed attestations.
- **Checked on-chain.** The contracts verify quote and attestation signatures, the 0.1%–10% fee band, each pool's limits and that shares add up to 100%.
- **Replay and double-claim protection.** Each attestation, UPI reference and hold reference can be used once.
- **Claims are bounded.** A claim must name the trade's UPI reference, be dated inside the cover period, and pays no more than the smaller of the amount held and the cover.
- **Separated powers.** Only the team can change pool limits. A write-off needs the recovery agent's proposal and the team's confirmation. A seller with unpaid claim debt cannot insure a new trade.

---

## Status

As of 5 December 2026:

| Part                 | Where                                                                                      | State                                                                |
| -------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| **Web app**          | `apps/web`                                                                                 | Runs on mock data and still shows the earlier one-firm design        |
| **Contracts (v2)**   | `packages/contracts`                                                                       | Deployed to Hedera testnet; 72 local tests pass                      |
| **Evidence service** | `apps/evidence`                                                                            | Offline tests pass                                                   |
| **Agents, Demo Bank** | `apps/agents`, `apps/demo-bank`                                                           | Offline tests pass; not yet run live                                 |
| **Full trade on testnet** |                                                                                       | Not yet run                                                          |

Contract addresses and the interface are in [`docs/CONTRACTS_V2.md`](./docs/CONTRACTS_V2.md). [`docs/CONTRACTS_GUIDE.md`](./docs/CONTRACTS_GUIDE.md) describes the earlier v1 contracts.

---

## Quick Start

**Prerequisites:** [Bun](https://bun.sh/)

```bash
# Install dependencies
bun install

# Launch the web app at http://localhost:3000
bun run dev:web
```

**Other scripts**

```bash
bun run build        # Production build
bun run start        # Start production server
bun run test         # Evidence, Demo Bank and agent tests
bun run typecheck    # Type-check the services

bun run dev:evidence    # Evidence service
bun run dev:demo-bank   # Labelled test bank
bun run dev:agents      # The six agents
bun run setup:testnet   # Create the Hedera topics and agent settings
bun run trade           # Guided end-to-end trade
```

Each service needs its own `.env`; start from its `.env.example` and read its README.

---

## Limitations

Taint Zero is an **early prototype**, and we want to be upfront about what it does and does not do.

- **It cannot stop a bank from freezing money.** It prices that risk, pays from the insurers' pools on a proven hold, and prepares evidence to contest the lien.
- **A payout is repayable.** If the bank releases the held money, the seller owes it back to the pools.
- **Regulatory scope.** Commercial insurance underwriting in India requires an **IRDAI licence** or a sandbox / licensed-partner arrangement.
- **Testnet only.** All on-chain activity targets Hedera Testnet.
- **Holds are simulated.** `hold_demo` reads a hold from a labelled test bank, because a real bank hold cannot be tested without a real freeze.
- **No policy token yet.** A policy is a record in `PolicyManager`.
- **The web app is a mock-up.** It is not connected to the agents or the contracts.

---

## Roadmap

| Phase         | Goal                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Prototype** | One live trade on testnet from bank proof through hold payout and `repay()`, then connect the web app to the three insurers' agents.       |
| **Pilot**     | Invite-only small P2P trades (₹100–500) with real bank proofs.                                                                             |
| **Next**      | Automated RBI 20-day reply workflow and an optional seller-side auto-cover policy bot.                                                     |
| **Later**     | Embeddable risk-pricing, escrow and recovery API/SDK for exchanges, ramps and OTC desks.                                                   |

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
