# Deploying Taint Zero to Hedera testnet

This guide takes you from nothing to the v2 contracts, live and wired on Hedera testnet (chain 296):
`AttestationVerifier`, three `InsurancePool`s, `PolicyManager`, `Escrow` and `BuyerLock`. It ends with a deployment file the agent
builders can use. Run every command in PowerShell from `packages/contracts` unless a step says otherwise.

**Who does what**
- **Deployer** (owner of every contract): Hedera account `0.0.11701457`, EVM
  `0x2256220d2dbd5cb27e452c34265d18a0a31f80d5`. This account is also the team treasury that funds the pools.
- **Agent builders**: each agent has its own ECDSA account (step 2).

**Never** paste a private key into chat, a commit, a log or an HCS message.

---

## Step 0. One-time setup (about 5 minutes)

1. Install Node.js 22 or newer.
2. Install the dependencies and check that everything passes locally:
   ```powershell
   npm install --workspaces=false
   npm test
   ```
   You should see `72 passing`. Plain `npm install` fails with `Unsupported URL Type "workspace:"`: the repo
   root is a Bun workspace, and `--workspaces=false` tells npm to install only this package. The same applies in
   `apps/evidence`.

## Step 1. Testnet HBAR for gas

1. Open <https://portal.hedera.com>, sign in and select **Testnet**.
2. Use the faucet to send testnet HBAR to the deployer `0.0.11701457`. 100 HBAR is plenty.
3. The deploy script prints the balance, so you can check it there.

## Step 2. Create the agent accounts

Each agent needs its own **ECDSA** account. Create them in the portal (**Create account**, key type **ECDSA**):

| Agent | Needs USDC association? | Used in the deploy as |
| --- | --- | --- |
| Insurer-A, Insurer-B, Insurer-C | Yes: they receive their margin | `INSURER_ADDRESSES` |
| recovery.taintzero.eth | Yes: it repays recoveries | `RECOVERY_AGENT` |
| Seller (wallet the Seller Agent signs with) | Yes | — |
| Buyer (wallet the Buyer Agent uses) | Yes: it receives the USDC | — |

- For each account, write down the **EVM address** (`0x…`). Give each private key only to the person building that
  agent.
- Fund each account with a little testnet HBAR from the faucet (10 HBAR each is enough).

## Step 3. Fix the evidence service's signing key

The verifier trusts exactly one signer: the evidence service's `ATTESTER_PRIVATE_KEY`.
- Without that key, the service makes up a new key on every restart, and every proof would fail on-chain.
- Changing the key later means redeploying the verifier, or rotating it with `setAttester`.

1. Open `apps/evidence/.env`. If `ATTESTER_PRIVATE_KEY` and `ATTESTER_ID_SALT` already have values, **skip to 3**.
2. Otherwise, from `apps/evidence`, append fresh values without printing them:
   ```powershell
   $k = node -e "console.log(require('ethers').Wallet.createRandom().privateKey)"; Add-Content .env "ATTESTER_PRIVATE_KEY=$k"; Remove-Variable k
   ```
   ```powershell
   $s = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"; Add-Content .env "ATTESTER_ID_SALT=$s"; Remove-Variable s
   ```
3. Start the service (`npm run dev` in `apps/evidence`) and leave it running. Check
   <http://localhost:4000/v1/attester>: `signer` is the address the verifier will trust.

## Step 4. Store the deployer's key

**Option A: a local `.env`.** Put `HEDERA_RPC_URL=https://testnet.hashio.io/api` and `HEDERA_PRIVATE_KEY=0x…` in
`packages/contracts/.env` (gitignored; see `.env.example`). `hardhat.config.ts` loads it, and no password is asked.

**Option B: Hardhat's keystore.** It holds the values encrypted, and asks for a password the first time.

```powershell
npx hardhat keystore set HEDERA_RPC_URL
```
Enter `https://testnet.hashio.io/api`.

```powershell
npx hardhat keystore set HEDERA_PRIVATE_KEY
```
Enter the deployer's ECDSA private key (`0x` + 64 hex characters). You type it into your own terminal, nowhere else.

## Step 5. Give the deployer test USDC

1. Associate the deployer with USDC (token `0.0.429274`):
   ```powershell
   npm run associate
   ```
2. Open <https://faucet.circle.com>, choose **Hedera Testnet**, and send USDC to `0.0.11701457`. Repeat if you want
   more; the pool's size limits how big a trade can be insured.

## Step 6. Deploy v2

Steps 0–5 are the same for v2 and were already done for v1: the deployer's HBAR, the six agent accounts, the attester
key, the keystore and the deployer's USDC. Start here.

Set the inputs: the three insurer addresses **in this order: Sentinel, Vanguard, Alpha** (the old Insurer-A, B and C
accounts), and the recovery agent.

```powershell
$env:INSURER_ADDRESSES="0x02b88D9EBFCf351B0504f0926da57507716876c3,0x45690434f5ae1097182a9085302aae8BD77eb3D0,0x034f6bA5816Ff87C4Bd63E62767a6760A4B0695F"
```
```powershell
$env:RECOVERY_AGENT="0x4a4cBed9c79a5828aa77C000440E8ac3D62Ca91a"
```

Optional settings, sized for faucet amounts:

```powershell
$env:POOL_MAX_TOTAL_USDC="1000"; $env:POOL_MAX_PER_TRADE_USDC="100"
```

| Setting | Default | Meaning |
| --- | --- | --- |
| `MARGINS_BPS` | `10,20,5` | Sentinel, Vanguard, Alpha margins (from `apps/agents/config/agents.json`) |
| `STOP_LINES_PCT` | `60,75,85` | Each pool refuses reservations above this utilization |
| `POOL_MAX_TOTAL_USDC` | 1000 | Max cover each pool may have reserved in total |
| `POOL_MAX_PER_TRADE_USDC` | 100 | Max cover each pool may reserve for one policy |
| `MAX_PAYMENT_WINDOW_SECONDS` | 7200 | Latest payment deadline a seller may set at `lock` |
| `MAX_LOCK_BPS` | 3000 | Highest buyer lock an offer may ask for (30% of the trade) |
| `REVIEW_PERIOD_SECONDS` | 1209600 | How long a buyer review stays open (14 days); use a few minutes for a demo |
| `VERIFIER_ADDRESS` | empty | Reuse this deployed `AttestationVerifier` instead of deploying one (it must trust the evidence service's signer and be owned by the deployer). The evidence service's `.env` then needs no change. |

With the evidence service running (it gives the attester address), deploy:

```powershell
npm run deploy
```

The script:
1. Deploys `AttestationVerifier` (or reuses `VERIFIER_ADDRESS`), three `InsurancePool`s, `PolicyManager`, `Escrow` and `BuyerLock`.
2. Wires them together: verifier consumers, pools → PolicyManager, PolicyManager → Escrow, BuyerLock and the recovery agent.
3. Registers the three insurers with their pools and margins.
4. Associates all six USDC-holding contracts with USDC.
5. Writes `deployments/hedera-testnet.json` and `deployments/abi/`.

The v1 record stays in `deployments/v1/`.

## Step 7. Point the evidence service at the new verifier

1. In `apps/evidence/.env`, set `ATTESTER_VERIFYING_CONTRACT` to the new `AttestationVerifier` address the deploy
   printed. Restart the service.
2. Check that they agree:
   ```powershell
   $env:VERIFIER_ADDRESS="0xNewVerifier"; npm run crosscheck
   ```
   Every line must say `OK`. This includes the `HoldAttestation` type hash.

## Step 8. Fund the pools

Each insurer has its own pool. A pool can only reserve up to its stop line: with 10 USDC in Sentinel's pool (60%),
Sentinel can carry at most 6 USDC of cover.

To split the amount across all three pools:
```powershell
$env:AMOUNT_USDC="30"; $env:POOL="all"; npm run fund-pool
```

To fund one pool:
```powershell
$env:AMOUNT_USDC="10"; $env:POOL="sentinel"; npm run fund-pool
```

## Step 9. Agent wallets

The six accounts are already associated with USDC. A new wallet needs:

```powershell
$env:ACCOUNT_PRIVATE_KEY="0xAgentKey"; npm run associate; Remove-Item Env:ACCOUNT_PRIVATE_KEY
```

## Step 10. Check everything

```powershell
npm run status
```

Every line must say `OK`. The script also prints each pool's balance, reserved cover, utilization, amount owed back,
and limits.

## Step 11. Hand over to the agent builders

- **The deploy prints the five addresses for `apps/agents/.env`:** `ESCROW_ADDRESS`, `POLICY_MANAGER_ADDRESS`,
  `SENTINEL_POOL_ADDRESS`, `VANGUARD_POOL_ADDRESS`, `ALPHA_POOL_ADDRESS`.
- **Share** `deployments/hedera-testnet.json` and `deployments/abi/`. They aren't secret.
- **What the agents must change** (the quote's `seller` and `tradePaise`, `coverDuration`, the wallet pass, two-step
  write-off, gas limits) is in **[docs/CONTRACTS_V2.md](../../docs/CONTRACTS_V2.md)**.

## What a first live trade needs

- **Reclaim quota.** A full run uses 5 verifications: `pass_sbi`, `upi_sent_sbi`, `upi_received_sbi`, `hold_demo`
  and one re-check.
- **Seller USDC.** The seller wallet `0.0.11727232` holds the trade amount plus the fees (faucet.circle.com, account ID).
- **Small trades.** Keep cover under each pool's per-trade limit and stop line.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Reverts with no reason when USDC moves | A recipient isn't associated with USDC. Run `npm run status`; associate it. An insurer's margin waits in PolicyManager until it calls `withdrawMargin`. |
| `INSUFFICIENT_GAS` | Raise the `gasLimit`; gas estimation doesn't work for HTS calls. |
| `PickRejected(i, n)` | Pick `i` failed rule `n`; see the table in `docs/CONTRACTS_V2.md`. `checkPick` gives the same answer without sending. |
| `SharesNotFull(sum)` | The picks' `takeShareBps` must add up to 10,000. |
| `LockMismatch` | `lock` must use the policy's exact `tradeMicroUsdc` and the pass's buyer wallet. |
| `LockWindowClosed` | More than 30 minutes since `createPolicy`; `cancel` it and start again. |
| `AboveStopLine` / `AbovePerTradeLimit` / `AboveTotalLimit` | A pool is too small for its share; fund it or take a smaller cover. |
| `SellerHasDebt` | The seller has an unpaid claim; `repay` first. |
| `HoldUtrMismatch` / `HoldOutsidePeriod` | The hold must name the trade's UTR and be dated within the cover period. |
| `AttestationRejected(11)` on `createPolicy` | The wallet pass names another seller. The buyer must start `pass_sbi` with this seller's `sellerWallet`. |
| `AttestationRejected(n)` | See the verifier table in `docs/CONTRACTS_V2.md`. `1` (BadSignature) usually means `ATTESTER_VERIFYING_CONTRACT` is wrong: run `npm run crosscheck`. |
