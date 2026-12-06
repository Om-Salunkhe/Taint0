<div align="center">

<img src="./assets/logo 4.png" alt="Taint Zero" width="110" />

# Taint Zero

### Per-trade freeze cover for P2P crypto-to-fiat sellers

Three AI insurer agents compete to price the risk that a buyer's fiat payment is tainted.
Hedera smart contracts hold the money. ENS names prove who each agent is.

<br />

[![Live demo](https://img.shields.io/badge/Live_demo-taint0.vercel.app-2ea44f?style=for-the-badge)](https://taint0.vercel.app)
[![License](https://img.shields.io/github/license/Om-Salunkhe/Taint0?style=for-the-badge&color=2ea44f)](./LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/Om-Salunkhe/Taint0?style=for-the-badge)](https://github.com/Om-Salunkhe/Taint0/commits/master)

![Hedera](https://img.shields.io/badge/Hedera-Testnet-000000?style=flat-square&logo=hedera&logoColor=white)
![HCS](https://img.shields.io/badge/HCS-4_topics-000000?style=flat-square)
![HTS](https://img.shields.io/badge/HTS-USDC-000000?style=flat-square)
![ENS](https://img.shields.io/badge/ENSv2-taintzero.eth-5298FF?style=flat-square)
![ERC-8004](https://img.shields.io/badge/ERC--8004-on_Hedera-5298FF?style=flat-square)
![Reclaim](https://img.shields.io/badge/Reclaim-zkTLS-6C47FF?style=flat-square)
![x402](https://img.shields.io/badge/x402-agent_payments-0A0A0A?style=flat-square)

</div>

<div align="center">
<img src="./assets/header.png" alt="How trade works" width="820" />
</div>

---

## TL;DR

Anywhere in the world, a seller who sells stablecoins for local currency on a P2P market can have their bank account
frozen **weeks or months after the sale**, because the buyer's money came, often several hops back, from a fraud
victim. The seller did nothing wrong, could not have checked the buyer, and could not buy protection for that one
trade. **Taint Zero** fixes all three. The buyer proves facts about their own bank account with zkTLS, without revealing it. Three competing insurer
agents price the freeze risk and post signed quotes on Hedera Consensus Service. The seller's agent buys the cheapest
cover from insurers whose identity it has verified through ENS, and a Hedera smart contract escrows the USDC until
both sides prove the bank payment. If the bank later holds the money, a proven hold pays the seller out of the buyer's
lock and the insurers' pools within one transaction.

---

## Table of contents

1. [Why Taint Zero exists](#1-why-taint-zero-exists)
2. [How one trade works](#2-how-one-trade-works)
3. [Architecture](#3-architecture)
4. [Key architectural decisions](#4-key-architectural-decisions)
5. [Hedera integration](#5-hedera-integration)
   - 5.1 [Deployed contracts (Hedera testnet, chain 296)](#51-deployed-contracts-hedera-testnet-chain-296)
   - 5.2 [HCS topics](#52-hcs-topics)
   - 5.3 [Agent accounts](#53-agent-accounts)
6. [ENS integration](#6-ens-integration)
   - 6.1 [Where ENS changes behaviour](#61-where-ens-changes-behaviour)
   - 6.2 [Standards used](#62-standards-used)
   - 6.3 [ENS names and proofs](#63-ens-names-and-proofs)
7. [On-chain proof](#7-on-chain-proof)
8. [The insurers and their pricing](#8-the-insurers-and-their-pricing)
   - 8.1 [The formula](#81-the-formula)
9. [How the agents make money](#9-how-the-agents-make-money)
   - 9.1 [Where the money comes from](#91-where-the-money-comes-from)
   - 9.2 [Where one premium goes](#92-where-one-premium-goes)
   - 9.3 [Why it stays profitable](#93-why-it-stays-profitable)
10. [Security and privacy](#10-security-and-privacy)
11. [How the agents are deployed](#11-how-the-agents-are-deployed)
    - 11.1 [What runs inside the agents service](#111-what-runs-inside-the-agents-service)
12. [Repository map](#12-repository-map)
13. [Limitations](#13-limitations)
14. [License](#14-license)

---

## 1. Why Taint Zero exists

Across much of the world, P2P markets are how people move between crypto and their local currency. Every such trade
has two legs. The crypto leg is safe: it settles on-chain. The fiat leg is not. It arrives by bank transfer (UPI,
PIX, SEPA Instant, Faster Payments or any other rail) from an account the seller knows nothing about.

When that money traces back to a fraud complaint, the authorities ask the seller's bank to freeze it, often the
**entire account**, sometimes months after the trade. The seller becomes collateral damage in someone else's fraud.

|               |                                                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **$228.7B**   | moved in peer-to-peer crypto transfers, **96% of it in stablecoins** (Chainalysis, 2026 Global Crypto Adoption Index)       |
| **6.5M+**     | financial fraud complaints in India, with **₹55,000 Cr** reported (National Cyber Crime Reporting Portal, 2021–25, via PIB) |
| **₹8,189 Cr** | held under bank liens (same source)                                                                                         |

Stablecoins already carry a large share of the world's peer-to-peer money. Every time they are sold for local
currency, the fiat leg carries someone else's fraud risk, and today nobody prices it, insures it, or pays out when the
bank freezes it.

We started in India, our first market. One Binance P2P sale of 1,000 USDT led to three bank holds
totalling **₹2.19 lakh (about $2,600)** in September and October 2026. Even under a draft RBI rule (effective 1 April 2027) that limits a hold to the disputed amount, the seller loses access to that money for months and has only
**20 days** to prove where it came from. The same pattern exists wherever fast bank transfers meet P2P crypto markets.

We looked for anyone addressing this and found three missing pieces:

1. **No pre-trade check.** A seller cannot see whether the buyer's account looks like a salaried account or a rented
   mule account that received a burst of money yesterday.
2. **No price for the risk.** There is no way to pay a small premium to protect _this one trade_.
3. **Nothing after a freeze.** While a lien is contested, the seller has no money and no help writing the reply.

Exchanges answer this with KYC on the platform, but KYC says who the buyer is, not whether their money is clean.
Insurers do not cover it because they cannot see the buyer's bank. **Taint Zero exists because the facts needed to
price this risk are sitting in the buyer's online banking, and zkTLS finally lets us prove them without exposing
them.** Nothing in the design is tied to one country: a new market needs a bank proof for its banks and its payment
rail, and the contracts, agents and pricing stay the same.

---

## 2. How one trade works

<div align="center">
<img src="./assets/trade.png" alt="How trade works" width="820" />
</div>

| Step                      | Who                                      | What happens                                                                                                                                                                  | On-chain                                      |
| ------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| **1. Buyer proves bank**  | Buyer, evidence service                  | The buyer proves their account from their own netbanking. The service signs a wallet pass with yes/no facts and rounded risk numbers, never the raw data.                     | —                                             |
| **2. Insurers quote**     | Buyer's agent, Sentinel, Vanguard, Alpha | The buyer's agent posts the request (hashes only). Each insurer replies within 30 seconds with a signed menu (80%, 100% or 150% cover) or a refusal.                          | HCS                                           |
| **3. Seller buys cover**  | Seller's agent                           | Checks each insurer's ENS identity, takes the cheapest verified cover, pays the fees and locks the USDC in escrow.                                                            | `createPolicy()`, `lock()`                    |
| **4. Buyer pays by UPI**  | Buyer, seller, evidence service          | Both sides prove the payment. A match releases the USDC to the buyer. A mismatch refunds; no payment in time, the trade expires.                                              | `release()`, `refundOnMismatch()`, `expire()` |
| **5. Bank freezes money** | Seller, recovery agent, team             | The seller proves the hold. The buyer's lock pays first, then the insurers' pools. The seller repays if the bank releases the money; otherwise the team confirms a write-off. | `claim()`, `repay()`, `writeOff()`            |
| **6. No freeze**          | Anyone                                   | After the claim window, the buyer's lock is returned and the insurers keep the fees.                                                                                          | `releaseLocked()`                             |

**The seller's cover rule** is fixed code, not a model: take the cheapest full 100% cover; upgrade to 150% if it costs
at most 10 basis points more; take 150% if nobody fills 100%; take 80% only if nothing else is fully covered;
otherwise decline the trade.

The buyer can also **list first** (`POST /api/listings`): one bank proof, after which the matching agent lists the
buyer by risk group so sellers can see who fits their sale (`GET /api/matches`). A buyer may pay a small fee over
x402 to have the agent match them to a seller's offer automatically.

---

## 3. Architecture

<div align="center">
<img src="./assets/architectureapp.png" alt="Taint Zero architecture: raw bank data never leaves the attester; contracts only see signed attestations" width="820" />
</div>

Three parts, each with exactly one job. **Contracts hold the money and enforce the rules. Agents make every decision.
The web app shows their state and passes on the user's choices.** The evidence service proves bank facts for all of
them.

---

## 4. Key architectural decisions

**1. Competing insurers, not one firm.** Our first design was a single firm with one view of risk and no price
discovery. Three independent insurers (Sentinel, Vanguard and Alpha), each with its own pool, key and risk appetite,
give the seller a real market and can share one policy when a trade is too big for one pool
([v2](docs/CONTRACTS_V2.md)).

**2. The model advises; code signs.** An LLM may move a price only within its insurer's band (±10, 20 or 30%). Code
clamps the answer, applies the fee floor and cap, and signs; the contracts check the fee band again. A prompt
injection or a hallucination can never bankrupt an insurer.

**3. Prove rounded facts, never raw values.** zkTLS bank proofs are turned into signed yes/no rules and rounded numbers,
and everything else is discarded. That is enough to price the risk and too coarse to identify anyone.

**4. HCS as the message bus.** The agents talk only through four HCS topics that only they can write to, and every
message's payer is checked against its role. The market gets a tamper-proof audit trail, and consensus timestamps
give a fair clock for the 30-second quote window.

**5. The payout is a debt, and the buyer has a stake.** A claim is paid from a 10–30% buyer lock first, then from the
pools, and the seller repays if the hold is lifted. Bridging instead of granting keeps premiums low, and risky buyers
bear the first loss ([v3](docs/CONTRACTS_V3.md)).

**6. Identity from ENS, not config.** A quote counts only if its signer is a verified account of a live insurer name
under `taintzero.eth`; otherwise it is rejected. Keys in a config file could not be verified by anyone else, and
changing them needed a redeploy. Now the ENS subtree is the market ([details](#6-ens-integration)).

**7. Agents pay agents.** Alpha buys Vanguard's fraud check over x402, in USDC on Hedera, instead of guessing.

**8. Never fake a step.** Missing contracts throw `ContractsNotReady` and the UI says "not available yet". There is no
mock data: in a product about trust, a demo that pretends is worse than one that admits a gap.

---

## 5. Hedera integration

Hedera is where the money and the market live. Taint Zero uses five Hedera services, each for a reason.

| Hedera service                   | How Taint Zero uses it                                                                                                                                                                                                                   | Why Hedera                                                                                                      | Code                                                                                         |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **Smart Contract Service (EVM)** | `PolicyManager`, `Escrow`, `BuyerLock`, three `InsurancePool`s and `AttestationVerifier`. They verify EIP-712 quotes and attestations, enforce the fee band, pool limits and share sums, hold escrow and pay claims.                     | Fixed, low fees make a premium of a few cents economical; fast finality fits a 30-minute payment window.        | [`packages/contracts/contracts`](packages/contracts/contracts)                               |
| **Token Service (HTS)**          | All money is testnet USDC, HTS token [`0.0.429274`](https://hashscan.io/testnet/token/0.0.429274). Every contract associates itself with USDC through the HTS system contract at `0x167`.                                                | Native stablecoin with no bridge risk.                                                                          | [`HederaTokenAssociation.sol`](packages/contracts/contracts/HederaTokenAssociation.sol)      |
| **Consensus Service (HCS)**      | Four topics form the agents' message bus. The submit key is a 1-of-6 key list, so only the six agents can post, and every reader checks that the payer matches the role.                                                                 | Ordered, timestamped, public and cheap. Consensus timestamps are the fair clock for the 30-second quote window. | [`apps/agents/src/bus.ts`](apps/agents/src/bus.ts), [`hedera.ts`](apps/agents/src/hedera.ts) |
| **Accounts and Mirror Node**     | One ECDSA account per agent with an EVM alias, created and associated with USDC by [`setup-testnet.ts`](apps/agents/scripts/setup-testnet.ts). The agents and the web app read topic messages, payers and balances from the mirror node. | One key works for HCS, HTS and EVM calls.                                                                       | [`apps/agents/src/hedera.ts`](apps/agents/src/hedera.ts)                                     |
| **x402 on Hedera**               | Vanguard's `/fraud-check` and the buyer's auto-match are paid endpoints using the `exact` Hedera scheme through the Blocky402 facilitator.                                                                                               | Agent-to-agent micropayments in the same USDC.                                                                  | [`apps/agents/src/fraud.ts`](apps/agents/src/fraud.ts)                                       |
| **ERC-8004 on Hedera**           | Every agent is registered in the ERC-8004 Identity Registry on Hedera testnet ([`0x8004A818…BD9e`](https://hashscan.io/testnet/contract/0x8004A818BFB912233c491871b3d84c89A494BD9e)), linked both ways to its ENS name.                  | The agent's on-chain registry entry lives on the same chain as its money.                                       | [`apps/agents/scripts/ens/erc8004.ts`](apps/agents/scripts/ens/erc8004.ts)                   |

The agents use the Hiero SDK (`@hiero-ledger/sdk`) for HCS and viem over the Hashio JSON-RPC relay for contracts.

### 5.1 Deployed contracts (Hedera testnet, chain 296)

Deployed 2026-12-05 (v3). Machine-readable record: [`packages/contracts/deployments/hedera-testnet.json`](packages/contracts/deployments/hedera-testnet.json); ABIs in [`deployments/abi/`](packages/contracts/deployments/abi).

| Contract                   | Hedera ID      | EVM address                                                                                                                     |
| -------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| PolicyManager              | `0.0.11745153` | [`0xEeA3662fd0f5DDa5DeaFC26C5Da0eC9605C4F8B0`](https://hashscan.io/testnet/contract/0xEeA3662fd0f5DDa5DeaFC26C5Da0eC9605C4F8B0) |
| Escrow                     | `0.0.11745155` | [`0x1e996D9323085C90969404eE71fDf7178820EB5a`](https://hashscan.io/testnet/contract/0x1e996D9323085C90969404eE71fDf7178820EB5a) |
| BuyerLock                  | `0.0.11745157` | [`0xdEdFF856e37c234612B5686CD60f9921486D8935`](https://hashscan.io/testnet/contract/0xdEdFF856e37c234612B5686CD60f9921486D8935) |
| InsurancePool: Sentinel    | `0.0.11745146` | [`0x88632eDD9d7DBb4D55660fB8c8Bc86322e0f1D8b`](https://hashscan.io/testnet/contract/0x88632eDD9d7DBb4D55660fB8c8Bc86322e0f1D8b) |
| InsurancePool: Vanguard    | `0.0.11745148` | [`0x572D967fC6789eaF9e4f05Fc80efCE46F37d864a`](https://hashscan.io/testnet/contract/0x572D967fC6789eaF9e4f05Fc80efCE46F37d864a) |
| InsurancePool: Alpha       | `0.0.11745150` | [`0x66008623fC82554750F814D31b708E7935b988ca`](https://hashscan.io/testnet/contract/0x66008623fC82554750F814D31b708E7935b988ca) |
| AttestationVerifier        | `0.0.11733671` | [`0xd036d7eFBe47aA30158e1da349Ebd8Ee50b4b37B`](https://hashscan.io/testnet/contract/0xd036d7eFBe47aA30158e1da349Ebd8Ee50b4b37B) |
| USDC (HTS token)           | `0.0.429274`   | `0x0000000000000000000000000000000000068cDa`                                                                                    |
| ERC-8004 Identity Registry | —              | [`0x8004A818BFB912233c491871b3d84c89A494BD9e`](https://hashscan.io/testnet/contract/0x8004A818BFB912233c491871b3d84c89A494BD9e) |

### 5.2 HCS topics

| Topic     | ID                                                               | Who may post                    | Carries                                                  |
| --------- | ---------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------- |
| requests  | [`0.0.11742929`](https://hashscan.io/testnet/topic/0.0.11742929) | Buyer's agent                   | Trade request with proof hashes and rounded risk numbers |
| quotes    | [`0.0.11742931`](https://hashscan.io/testnet/topic/0.0.11742931) | The insurer named in the quote  | Signed EIP-712 quote menu, or a refusal with a reason    |
| decisions | [`0.0.11742934`](https://hashscan.io/testnet/topic/0.0.11742934) | Seller's agent                  | Chosen offers, rejected quotes and why                   |
| evidence  | [`0.0.11742937`](https://hashscan.io/testnet/topic/0.0.11742937) | Buyer, seller or recovery agent | Payment and hold evidence hashes, claim references       |

### 5.3 Agent accounts

| Agent                              | Hedera account                                                     | EVM address                                  |
| ---------------------------------- | ------------------------------------------------------------------ | -------------------------------------------- |
| Sentinel                           | [`0.0.11727204`](https://hashscan.io/testnet/account/0.0.11727204) | `0x02b88D9EBFCf351B0504f0926da57507716876c3` |
| Vanguard                           | [`0.0.11727213`](https://hashscan.io/testnet/account/0.0.11727213) | `0x45690434f5ae1097182a9085302aae8BD77eb3D0` |
| Alpha                              | [`0.0.11727221`](https://hashscan.io/testnet/account/0.0.11727221) | `0x034f6bA5816Ff87C4Bd63E62767a6760A4B0695F` |
| Recovery                           | [`0.0.11727224`](https://hashscan.io/testnet/account/0.0.11727224) | `0x4a4cBed9c79a5828aa77C000440E8ac3D62Ca91a` |
| Seller                             | [`0.0.11727232`](https://hashscan.io/testnet/account/0.0.11727232) | `0x6C5744FF2178599776E4477cC1cd947decD72619` |
| Buyer                              | [`0.0.11727238`](https://hashscan.io/testnet/account/0.0.11727238) | `0x9D03aF281f80404064230b0BFb7Cb27693cb1415` |
| Attester (evidence service signer) | —                                                                  | `0xbd1B2F74936df2C4EC7a08Cf14b7e99385F60Ca6` |

---

## 6. ENS integration

**In one line:** every Taint Zero agent is a name under `taintzero.eth`, and the seller's agent will not move money
on a quote unless the signer is an account that the insurer's ENS name has verifiably claimed on Hedera. The name,
not a config file, is the insurer's identity.

### 6.1 Where ENS changes behaviour

ENS is not a label in the UI. Removing it changes what the system does.

1. **Discovery.** The seller's agent lists the insurers from the `taintzero.insurers` record on `taintzero.eth` and
   reads each insurer's records. `agents.json` keeps pricing settings only, not identities.
2. **Verification before money moves.** For every signed quote, the seller's agent checks, from ENS alone, that:

   - the quote's EIP-712 signer is a verified **ENSIP-28** owned account of `<insurer>.taintzero.eth` on chain 296
     (the agent key's EIP-712 consent signature is checked, not just the record);
   - the **ENSIP-25** `agent-registration` record links the name to its **ERC-8004** entry on Hedera, and that entry
     names the same ENS name;
   - the insurer's `taintzero.status` record is not `paused`.

   Any failure, including ENS being unreachable, rejects the quote and the reason is posted on the `decisions` topic.
   Code: [`apps/agents/src/seller.ts`](apps/agents/src/seller.ts), [`ens.ts`](apps/agents/src/ens.ts).

3. **Self-updating identity.** After quoting, each insurer rewrites its own `taintzero.status` (open or paused, pool
   use) with its own key, through **ENSv2 Enhanced Access Control**: it may set only `agent-context`,
   `taintzero.status` and `payment-preference`, and only on its own resolver. We tested that Sentinel can write its
   own status and is refused on Vanguard's.
4. **Fleet management.** The subtree is the market. `bun run ens:fleet prune alpha` removes Alpha and the seller's
   agent immediately stops accepting its quotes; `ens:fleet spawn alpha` brings it back.
5. **Live in the web app.** The [`/agents/info`](https://taint0.vercel.app/agents/info) page resolves every name live
   and shows each verification tick (owned account, ERC-8004 link, payment preference). Nothing is hard-coded:
   [`taint0.vercel.app/api/ens`](https://taint0.vercel.app/api/ens) returns the live result.

### 6.2 Standards used

| Standard | Record                                                                             | Value for each agent                                                            |
| -------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| ENSv2    | UserRegistry subtree + one PermissionedResolver per insurer and the recovery agent | Each name owned by the agent's own key                                          |
| ENSIP-11 | `addr` for coin type `0x80000000 \| 296`                                           | The agent's Hedera EVM address                                                  |
| ENSIP-25 | `agent-registration[<ERC-7930 registry>][<agentId>]`                               | Links the name to its ERC-8004 entry on Hedera                                  |
| ENSIP-26 | `agent-context`                                                                    | What the agent does, its cover levels and fee cap, generated from `agents.json` |
| ENSIP-28 | `accounts[296]` + EIP-712 consent                                                  | The Hedera account the agent signs quotes with                                  |
| ENSIP-31 | `payment-preference`                                                               | USDC on Hedera testnet (HTS `0.0.429274`)                                       |
| Custom   | `taintzero.status`, `taintzero.insurers`                                           | Live capacity; the list of live insurers                                        |

### 6.3 ENS names and proofs

Network: **Sepolia ENSv2** (chain 11155111). Record: [`packages/contracts/deployments/ens-sepolia.json`](packages/contracts/deployments/ens-sepolia.json).

| Name                                                                               | Role                                       | Owner / Hedera address                       | Resolver                                     | ERC-8004 ID (Hedera) |
| ---------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------- | -------------------------------------------- | -------------------- |
| [`taintzero.eth`](https://sepolia.app.ens.domains/taintzero.eth)                   | Root (team)                                | `0x2256220d2Dbd5cb27e452C34265d18A0A31f80d5` | `0x66DAe02e9488948eCc567b141Ab44749F4869fE9` | —                    |
| [`sentinel.taintzero.eth`](https://sepolia.app.ens.domains/sentinel.taintzero.eth) | Insurer (careful)                          | `0x02b88D9EBFCf351B0504f0926da57507716876c3` | `0xAfFaa6a438aC5d5633c7c0659833E9180a787C0D` | #402                 |
| [`vanguard.taintzero.eth`](https://sepolia.app.ens.domains/vanguard.taintzero.eth) | Insurer (balanced, sells x402 fraud check) | `0x45690434f5ae1097182a9085302aae8BD77eb3D0` | `0x4aAe0aA319723a8F0Be3b6F362524AaEf02E989d` | #403                 |
| [`alpha.taintzero.eth`](https://sepolia.app.ens.domains/alpha.taintzero.eth)       | Insurer (bold)                             | `0x034f6bA5816Ff87C4Bd63E62767a6760A4B0695F` | `0xAF0a37850CE73547E056E5B17D03E5d045dB1522` | #404                 |
| [`recovery.taintzero.eth`](https://sepolia.app.ens.domains/recovery.taintzero.eth) | Recovery agent                             | `0x4a4cBed9c79a5828aa77C000440E8ac3D62Ca91a` | `0x5e74e1EEFa121Fa895872f00E8532989081Ffd00` | #405                 |
| [`seller.taintzero.eth`](https://sepolia.app.ens.domains/seller.taintzero.eth)     | Seller's agent                             | `0x6C5744FF2178599776E4477cC1cd947decD72619` | `0x66DAe02e9488948eCc567b141Ab44749F4869fE9` | #409                 |
| [`buyer.taintzero.eth`](https://sepolia.app.ens.domains/buyer.taintzero.eth)       | Buyer's agent                              | `0x9D03aF281f80404064230b0BFb7Cb27693cb1415` | `0x66DAe02e9488948eCc567b141Ab44749F4869fE9` | #410                 |

Subregistry (UserRegistry) for `taintzero.eth`: `0x691194de1370191A3925e00653CdA781D02aF742`.

Verify it yourself:

```bash
cd apps/agents
bun run ens:check        # resolves every name through the Universal Resolver and verifies every link
curl https://taint0.vercel.app/api/ens   # the same check, run live by the deployed agents
```

Tests encode the records against the ENSIP examples, including the spec's Sepolia domain separator, and check that the
seller drops a pruned insurer: [`apps/agents/test/ens.test.ts`](apps/agents/test/ens.test.ts). Full design:
[docs/ENS_INTEGRATION.md](docs/ENS_INTEGRATION.md).

---

## 7. On-chain proof

The complete policy lifecycle has run on the v3 contracts on Hedera testnet. Each link opens the transaction on
HashScan.

| Step                               | Function                       | Transaction                                                                                                                     |
| ---------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Insure the trade                   | `PolicyManager.createPolicy`   | [`0xb2d14f88…fd20`](https://hashscan.io/testnet/transaction/0xb2d14f8826f5620f747da5b5142d3a4bf61b1f77aa9d50e83ae736f8ef53fd20) |
| Lock the seller's USDC             | `Escrow.lock`                  | [`0x3ad30dd3…940d`](https://hashscan.io/testnet/transaction/0x3ad30dd30b67e79756fa985e3de16e0de4df2795adeb286ad19635b24505940d) |
| Buyer marks the payment sent       | `Escrow.markPaymentStarted`    | [`0x240aea32…2f98`](https://hashscan.io/testnet/transaction/0x240aea32a60580a5ba243339090d1164d830ac0f5eb7ed0c6bb04fafb5b22f98) |
| Release on matching payment proofs | `Escrow.release`               | [`0xa1c286b1…cc44`](https://hashscan.io/testnet/transaction/0xa1c286b1cd59964c9af056777767592a191719a57933de8b19b4a439b0d8cc44) |
| Pay a proven bank hold             | `PolicyManager.claim`          | [`0x720b8df6…638e`](https://hashscan.io/testnet/transaction/0x720b8df64aeb3f7ec62b9e18d6e3af25bdedb1d5063ec320608acf279587638e) |
| Repay after the hold lifts         | `PolicyManager.repay`          | [`0xd05fc9c3…30e3`](https://hashscan.io/testnet/transaction/0xd05fc9c3875f14681632b632f67ff61faba99f454c44cfa05aab253dfb1d30e3) |
| Insurer withdraws its margin       | `PolicyManager.withdrawMargin` | [`0x2fa3d5a6…caa0`](https://hashscan.io/testnet/transaction/0x2fa3d5a6e0bc7ea74c0a9b321a8c0c16c38d3fa7e4ba8d3f642f24fca58bcaa0) |

The agents' messages for these trades are on the four [HCS topics](#52-hcs-topics) above.

---

## 8. The insurers and their pricing

| Setting                        | Sentinel (careful)       | Vanguard (balanced)             | Alpha (bold)                              |
| ------------------------------ | ------------------------ | ------------------------------- | ----------------------------------------- |
| **ENS name**                   | `sentinel.taintzero.eth` | `vanguard.taintzero.eth`        | `alpha.taintzero.eth`                     |
| **Risk groups covered**        | A                        | A, B, C                         | A, B, C, D                                |
| **View of risk (× PD)**        | 1.0                      | 1.0                             | 0.8                                       |
| **Pool-use charge**            | 2%                       | 1%                              | 0.5%                                      |
| **Margin**                     | 0.10%                    | 0.20%                           | 0.05%                                     |
| **Model may move the rate by** | ±10%                     | ±20%                            | ±30%                                      |
| **Stops quoting above**        | 60% pool use             | 75% pool use                    | 85% pool use                              |
| **Outside data**               | None                     | Sells its fraud check over x402 | Buys it over x402 when no salary is shown |

| Risk group                 | What the signed proof shows                                                  | Starting PD | Buyer lock |
| -------------------------- | ---------------------------------------------------------------------------- | :---------: | :--------: |
| **A. Salaried**            | A salary credit and no sudden incoming money                                 |    0.4%     |    10%     |
| **B. Settled**             | No salary; lowest balance at least 2× the trade; no sudden incoming money    |    1.5%     |    20%     |
| **C. Thin**                | Lowest balance 1–2× the trade; no sudden incoming money                      |     4%      |    30%     |
| **D. Rented-mule pattern** | Half or more of the balance arrived in the last 3 days, after 10+ quiet days |     25%     |    30%     |

The insurers use OpenAI's GPT-6 Luna (Responses API, strict structured output) to move a price inside its band and
explain why. The recovery agent uses it to judge timing and draft letters. All settings live in
[`apps/agents/config/agents.json`](apps/agents/config/agents.json).

### 8.1 The formula

$$
\text{Fee rate} = \underbrace{PD \times \big(LGD \times \min(m, 1) + E \times \max(m - 1, 0)\big)}_{\text{Expected loss}} + \underbrace{r_{cap} \times U^2 \times m}_{\text{Cost of pool use}} + \underbrace{M}_{\text{Margin}}
$$

| Symbol  | Meaning                                                                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------ |
| `PD`    | Chance that the trade ends in a paid claim, from the risk group and the insurer's own record                 |
| `LGD`   | Share of a payout never recovered: 50% to start                                                              |
| `m`     | Cover level as a multiple of the trade: 0.8, 1 or 1.5                                                        |
| `E`     | Share of cover above 100% never recovered: 15% to start (0.6 chance of a larger hold × 0.25 never recovered) |
| `U`     | Share of the insurer's pool already promised to open policies, read live from the chain                      |
| `r_cap` | How fast the price rises as the pool fills                                                                   |
| `M`     | The insurer's margin                                                                                         |

Fees are a share of the trade amount, scaled for cover longer than 7 days. A fee below 0.1% is raised to that floor,
and an offer above 10% is dropped. Each insurer learns per group after every closed policy:
`PD = (claims + 20 × PD_start) / (policies + 20)`.

**Starting rates for 100% cover, with 20% of each pool in use:**

| Buyer's group              | Sentinel |         Vanguard         |                    Alpha                    |
| -------------------------- | :------: | :----------------------: | :-----------------------------------------: |
| **A. Salaried**            |  0.38%   |          0.44%           |                    0.23%                    |
| **B. Settled**             | Refuses  |          0.99%           |                    0.67%                    |
| **C. Thin**                | Refuses  |          2.24%           |                    1.67%                    |
| **D. Rented-mule pattern** | Refuses  | Refuses, flags the buyer | 10.07% (over the cap; buys the fraud check) |

For Sentinel and a salaried buyer: `0.4% × 50% + 2% × 0.2² + 0.10% = 0.38%`. On a $100 trade that is $0.32 for 80%
cover, $0.38 for 100% and $0.45 for 150%.

---

## 9. How the agents make money

Each insurer agent runs as a self-funding business. It earns more than it pays out by construction, not by hope.

### 9.1 Where the money comes from

| Stream                  | Who earns                                          | How it is paid                                                             |
| ----------------------- | -------------------------------------------------- | -------------------------------------------------------------------------- |
| **Underwriting margin** | Each insurer (0.05–0.20% of every trade it covers) | Inside the premium; withdrawn on-chain with `PolicyManager.withdrawMargin` |
| **Pool yield**          | The capital behind each pool                       | The rest of the premium stays in the `InsurancePool` and raises its value  |
| **Selling data**        | Vanguard, $0.01 per fraud check                    | x402, USDC on Hedera; Alpha buys it within a $0.50 daily cap               |
| **Matching**            | The matching service, $0.05 per auto-match         | x402, paid by the buyer's agent                                            |

### 9.2 Where one premium goes

A salaried buyer at Sentinel pays **0.38%** of the trade:

| Part             | Share | Goes to                                |
| ---------------- | :---: | -------------------------------------- |
| Expected loss    | 0.20% | Stays in the pool to pay future claims |
| Cost of pool use | 0.08% | The pool's capital                     |
| Margin           | 0.10% | Sentinel                               |

### 9.3 Why it stays profitable

- **Priced above the expected loss.** The formula adds the cost of capital and a margin on top of the expected loss,
  and code rejects any model answer outside the band. The contracts check the fee band again.
- **Payouts come back.** A claim is a debt: when the bank lifts a hold, the seller repays the buyer's lock and the
  pools. Only the part never recovered is a real loss, which is why `LGD` starts at 50%.
- **The buyer takes the first loss.** A 10–30% buyer lock pays before any pool does.
- **No overreach.** Each insurer stops quoting at its own pool-use line (60%, 75% or 85%), and the price rises as the
  pool fills.
- **It learns.** Claim rates update per risk group after every closed policy, so prices track real losses.

**At scale:** covering just 1% of the $228.7B peer-to-peer flow at the starting rate above would bring in about
**$8.7M a year in premiums**: roughly **$2.3M of insurer margin** and **$1.8M for pool capital**, before any x402
revenue. This is an illustration from the live pricing settings, not current volume.

---

## 10. Security and privacy

- **No raw bank data anywhere.** The evidence service never returns or stores balances, names or account numbers. HCS
  messages, logs and browser bundles carry only hashes and rounded numbers.
- **Checked on-chain, not just off-chain.** The contracts verify quote and attestation signatures, the 0.1%–10% fee
  band, each pool's limits, and that shares add up to 100%.
- **Replay and double-claim protection.** Each attestation, payment reference and hold reference can be used once.
- **Bounded claims.** A claim must name the trade's payment reference, be dated inside the cover period, and pays no more
  than the smaller of the hold and the cover.
- **Separated powers.** Only the team can change pool limits. A write-off needs the recovery agent's proposal and the
  team's confirmation. A seller with unpaid claim debt cannot insure a new trade.
- **Verified identities.** Topic payers are checked against roles, quote signers against ENS, and every evidence
  statement against the pinned attester address.
- **Secrets stay on servers.** The agents API token is server-only; the Hedera operator key never reaches a server; no
  `.env` file is committed.

---

## 11. How the agents are deployed

All six agents (Sentinel, Vanguard, Alpha, buyer, seller and recovery) and the matching agent run in **one Node.js
process** ([`apps/agents/src/index.ts`](apps/agents/src/index.ts)) on Render, next to the evidence service and the Demo
Bank. Each agent still has its **own Hedera account and key**, its own ENS name and its own SDK client, so on-chain and
on HCS they act as separate parties. One process keeps the topic bus, the SQLite store and the shared pool reads in one
place, which is simpler and cheaper to run than six services. Setup: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

### 11.1 What runs inside the agents service

| Component                                          | What it does                                                                                                                                                                              |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Topic bus**                                      | Polls the four HCS topics from the mirror node about once a second, checks each message's schema and payer, stores it, and wakes the agents                                               |
| **Insurers ×3**                                    | Price each request, sign quotes, post them on HCS, and rewrite their ENS status                                                                                                           |
| **Buyer, seller, recovery, matcher**               | Rule-based trade flow, contract calls, claims, letters and buyer matching                                                                                                                 |
| **HTTP API** (`:10000` on Render, `:4200` locally) | The web app's only door in. `/health` is public; every other route needs the bearer token                                                                                                 |
| **x402 fraud check** (`:4300`)                     | Vanguard's paid endpoint. It listens on localhost inside the same container and is not exposed                                                                                            |
| **Sweeper** (every 60 s)                           | Insurers withdraw margins and close finished policies; the buyer's agent returns locks after the claim window; the recovery agent rechecks holds and reviews; the matcher reruns matching |
| **SQLite store**                                   | Trades, quotes and traces, on a persistent disk so they survive restarts and deploys                                                                                                      |

On startup the service logs each agent's account and USDC balance, the contracts it found, the live insurers it
resolved from ENS, and the evidence service's signer, then resumes any unfinished trades.

---

## 12. Repository map

| Path                                                             | What it is                                                                                                              |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [`apps/web`](apps/web)                                           | Next.js 15 web app over the agents API and the contracts (no mock data)                                                 |
| [`apps/agents`](apps/agents)                                     | The agents, their HTTP API, the HCS bus, ENS identities and x402 endpoints                                              |
| [`apps/evidence`](apps/evidence)                                 | Reclaim zkTLS bank proofs; signs EIP-712 attestations                                                                   |
| [`apps/demo-bank`](apps/demo-bank)                               | Labelled test bank used to prove holds (`hold_demo`)                                                                    |
| [`packages/contracts`](packages/contracts)                       | Solidity: PolicyManager, Escrow, BuyerLock, InsurancePool ×3, AttestationVerifier; addresses and ABIs in `deployments/` |
| [`packages/types`](packages/types), [`packages/ui`](packages/ui) | Shared TypeScript types and React components                                                                            |
| [`docs/`](docs)                                                  | Plan, contract interfaces (v2, v3), ENS integration, deployment                                                         |

---

## 13. Limitations

Taint Zero is a working prototype, and we want to be clear about what it does not do.

- **It cannot stop a bank from freezing money.** It prices the risk, pays from the pools on a proven hold, and
  prepares the evidence to contest the lien.
- **A payout is repayable.** If the bank releases the held money, the seller owes it back.
- **Holds are simulated.** `hold_demo` reads a hold from a labelled test bank, because a real hold cannot be tested
  without a real freeze. Bank proofs work on real SBI accounts and payment checks on real Kotak accounts
  (India) today; more banks and payment rails are next.
- **Testnet only.** All money is testnet USDC on Hedera; ENS names are on Sepolia.
- **One attester key.** The evidence service checks each Reclaim proof off-chain, so raw bank values never go on-chain,
  and signs rounded facts with one key that the contracts trust. Each attestation's Reclaim proof is published as a
  hash on the Hedera evidence topic (`reclaimProofHash`, with the claim identifiers in the evidence API), so anyone can
  tie it to the proof behind it. Verifying Reclaim's own attestor signatures on-chain is the next step.
- **Owner-set escrow.** `PolicyManager.setEscrow` is owner-controlled on this testnet deployment; it should become
  set-once or time-locked before mainnet.
- **One buyer and one seller key.** The agents act for one buyer and one seller account; there are no per-user
  accounts yet.
- **Starting risk numbers are estimates.** Claim probabilities are priors until there is real claims data; each
  insurer updates them as policies close.
- **Regulation.** Selling insurance needs a licence, or a sandbox or licensed-partner arrangement, in each market
  (in India, from IRDAI).

---

## 14. License

Distributed under the terms in [LICENSE](./LICENSE).

<div align="center">
  <sub>Built for safer P2P settlement, everywhere.</sub>
</div>
