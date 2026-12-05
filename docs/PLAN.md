# Taint Zero: full plan

As of 5 December 2026. This is the target product and what each part still needs. Proposed values are marked as
proposals and are not agreed until the team confirms them.

**Tags:** **Built** = in the code and tested offline, not yet run live. **Agents**, **Contracts**, **Evidence** and
**App** = the part that still needs work.

## 1. The product

A P2P sale of USDC for rupees, with cover against the seller's bank account being frozen. Protection comes from the
buyer's locked funds, the seller's premium and the underwriting pool.

## 2. Who does what

| Actor            | Role                                                           | Status     |
| ---------------- | -------------------------------------------------------------- | ---------- |
| Buyer agent      | Bank proof, payment proof, release, refund on mismatch         | Built      |
| Seller agent     | Picks cover, pays premium, locks USDC, claims, repays          | Built      |
| Sentinel         | Careful insurer: prices safe buyers                            | Built      |
| Vanguard         | Balanced insurer: prices most buyers, runs a fraud check       | Built      |
| Alpha            | Bold insurer: prices riskier buyers, can buy that check        | Built      |
| Recovery agent   | Evidence pack, bank letter, write-off proposal                 | Built      |
| Matching agent   | Finds buyers for sellers                                       | Built      |
| Evidence service | Signs bank, payment and hold proofs                            | Built      |

The earlier one-firm design with Treasury and Actuary agents is discarded.

## 3. Complete flow

### A. Setup

1. Seller and buyer connect wallets. **App**
2. Buyer completes a general bank check and states how much to buy. **Evidence, Agents**
3. Seller lists USDC (USDT and other currencies as placeholders) with an amount and cover period. **App**

### B. Matching

4. The matching agent searches using the buyer's verified bank history. **Built**
5. Seller sees possible buyers with price, risk group and fee, and starts a trade with one, in that buyer's own
   wallet. **Built**; the screen needs **App**.
6. Seller can also share the trade link to find a buyer. **App**
7. A buyer may pay a fee (x402) to have the agent match a seller's offer and start the trade, and is notified. **Built**

### C. Quoting

8. The selected buyer gets a trade pass tied to that trade and seller. **Built**
9. Insurers post offers or refuse within 30 seconds: cover level, fee and reason. **Built**
10. Offers also state the buyer lock, and prices count it. **Built**
11. Seller chooses the cover level before locking, or a fixed rule chooses. **Built**; the screen needs **App**.

### D. Locking and payment

12. Premium comes from spare USDC, or is deducted from the sale amount. **Built**
13. Policy is created and USDC locked, with a 30-minute payment deadline. **Built**
14. Buyer pays by UPI using a QR code. The payment link is **Built**; drawing the code needs **App**.
15. Both sides prove the payment: same reference, amount and day, from the verified account. **Built**

### E. Release

16. Buyer receives the unlocked USDC; the rest stays locked. **Built** (contracts v3)
17. Insurer margin is credited, the rest of the premium goes to its pool, and cover starts. **Built**

### F. Payment problems

| Case                | Result                                          | Status |
| ------------------- | ----------------------------------------------- | ------ |
| Seller silent       | Buyer agent adds 15 minutes and can release     | Built  |
| Proofs don't match  | Buyer refunds to the seller                     | Built  |
| Deadline passes     | USDC and premium return to the seller           | Built  |

### G. No freeze

18. After the cover period plus the claim grace (3 days now), the policy closes. **Built**
19. The buyer's locked USDC is released. **Built**

### H. Freeze

20. Seller proves the hold (Demo Bank for now). **Built**
21. Payout is the smaller of the amount held and the cover. **Built**
22. It comes from the buyer's lock first, then the pool. **Built**
23. Only the seller sees and downloads the dispute letter: the API needs the seller's wallet signature. **Built**; the
    screen needs **App**.
24. Hold lifted: seller repays, the buyer first and then the pool. **Built**. The buyer's review decides whether the
    buyer's part goes back to the buyer or to the pools; a team member approves a forfeit and the owner confirms it.
25. Money not recovered: write-off proposed, then confirmed by the team. **Built**

## 4. Pricing

### Buyer groups

| Group                | Meaning                                  | Starting claim chance |
| -------------------- | ---------------------------------------- | --------------------- |
| Safe                 | Salaried                                 | 0.4%                  |
| Balanced             | No salary, balance at least 2× the trade | 1.5%                  |
| Thin                 | Lower balance                            | 4%                    |
| Mule pattern or flagged | Declined once confirmed               | n/a                   |

Cover levels are 80%, 100% and 150%, depending on the insurer and group. Riskier buyers pay more and get less cover.

### Longer cover costs more (**Built**, base length 7 days)

Shown for a safe buyer at 100% cover:

| Period       | Fee         |
| ------------ | ----------- |
| Up to 7 days | 0.38%       |
| 14 days      | 0.76%       |
| 30 days      | about 1.63% |

### Keep cover periods short (proposal)

Offer 1, 7 and 30 days, with 7 as the default. Short periods reuse pool money faster, but freezes can arrive weeks
after a payment, so very short cover may protect little.

## 5. Buyer lock (proposal)

The lock follows the buyer's risk, not only the cover level. Tying it to cover level alone would give risky buyers,
who are limited to 80% cover, the smallest lock.

| Buyer    | Lock          |
| -------- | ------------- |
| Safe     | 10%           |
| Balanced | 20%           |
| Risky    | 30% (maximum) |

- The insurer states the lock in its signed offer. This changes the quote format. **Contracts, Agents**
- With several insurers on one policy, the highest lock applies.
- The proposed contract interface is in [BUYER_LOCK_INTERFACE.md](BUYER_LOCK_INTERFACE.md).
- Unused lock returns to the buyer.
- It opens only after the cover period and the claim grace, with no claim pending.

## 6. Worked example

10 USDC for ₹1,000, balanced buyer, 100% cover, 7 days. Illustrative, and larger than the current testnet pools allow.

- Premium 0.99% = **0.099 USDC** (0.02 margin, 0.079 to the pool)
- Buyer receives **8 USDC**; **2 USDC** is locked

| Outcome             | Seller receives | Buyer's lock           | Pool pays  |
| ------------------- | --------------- | ---------------------- | ---------- |
| No freeze           | nothing         | 2 returned             | 0          |
| ₹150 held           | 1.5 USDC        | 1.5 used, 0.5 returned | 0          |
| ₹600 held           | 6 USDC          | 2 used                 | 4          |
| ₹600 later released | repays 6 USDC   | 2 restored             | 4 restored |

## 7. Pool and staking

- Anyone stakes any amount and gets pool tokens. **Contracts, App**
- Premiums raise the share value, payouts lower it and repayments restore it.
- Only money not promised to open policies can be withdrawn.
- Loss order: the buyer's lock, then the pool. A first-loss stake from an insurer's operator is a possible later layer.
- Three pools exist today. Show them combined until staking is designed.
- Returns are uncertain. Longer-cover pricing helps only if claims don't rise as fast as fees. Don't promise a return.

## 8. Build order

1. **One live trade** on what exists, including hold, claim and repay.
2. **Agents only:** seller's cover choice, duration pricing, premium deduction, QR details and match ranking.
   **Built.**
3. **Contracts:** buyer lock, claim order and buyer repayment; test and redeploy.
4. **Staking:** pool tokens, deposits and withdrawals.
5. **Matching:** buyer directory, two-step bank check, buyer fee and notifications.
6. **Around it:** wallet login, private dispute letter, UPI app linking and hosting.

## 9. Open decisions

| Question                                   | Suggested answer                       |
| ------------------------------------------ | -------------------------------------- |
| Do insurers compete or act as one firm?    | Compete, as built                      |
| One pool or three?                         | Three, shown combined                  |
| Cover period for both sides?               | Seller chooses; the buyer lock follows |
| Lock percentages?                          | 10 / 20 / 30%                          |
| Claim grace?                               | 3 days; shorter for demos              |

## 10. Main risks

- Buyers may avoid a platform that locks their funds.
- An honest buyer can lose locked funds because of someone else's fraud.
- Claim chances are guesses until there is real data.
- A wave of freezes can drain a pool.
- Sellers may not repay.
- Offering insurance and public staking in India needs legal advice, including on IRDAI licensing.
