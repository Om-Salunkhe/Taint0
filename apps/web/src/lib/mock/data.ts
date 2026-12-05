import type {
  UnderwriterPool,
  DecisionEvent,
  MarketOverviewStats,
  TradeRecord,
  QuoteRecord,
  PolicyRecord,
  ClaimRecord,
  ProofRecord,
  TradeBuilderConfig,
  DemoAccountRecord,
  TokenAssociationRecord,
  AccountNotificationItem,
  PoolGuardrailConfig,
  ApprovalRequestItem,
  X402CheckItem,
  AgentCapabilityInfo,
  FirmDepartmentInfo,
  FirmGuardrailMatrix,
  FirmFeedTeaserEvent,
  MatchedBuyer,
  PoolRiskCap,
} from "@taintzero/types";

export const TRADE_BUILDER_CONFIG: TradeBuilderConfig = {
  network: {
    name: "Hedera Testnet",
    symbol: "Ħ",
    statusLabel: "Consensus Active",
  },
  tokens: [
    {
      id: "USDT",
      title: "USDT",
      subtitle: "Hedera HTS • 0.0.481900",
      badge: "Associated",
      badgeTone: "success",
      iconText: "₮",
    },
    {
      id: "USDC",
      title: "USDC",
      subtitle: "Hedera HTS • 0.0.481901",
      badge: "Associated",
      badgeTone: "success",
      iconText: "$",
    },
  ],
  fiatCurrencies: [
    { value: "INR" },
    { value: "AED", disabled: true, note: "Soon" },
    { value: "USD", disabled: true, note: "Soon" },
  ],
  coverWindows: [
    { value: "10m", label: "10 min", badge: "10m" },
    { value: "30d", label: "30 days", badge: "30d" },
    { value: "90d", label: "90 days", badge: "90d" },
  ],
  // Indicative only: the insurers quote the real trade once a buyer's bank
  // proof is in (apps/agents/src/pricing.ts).
  pricing: {
    agentRateInr: 90,
    // Longer cover costs more: the pool carries the risk for longer.
    coverWindowPremiumPct: { "10m": 0.25, "30d": 0.85, "90d": 1.45 },
    // Mirrors apps/agents/config/agents.json and the 10 / 20 / 30% buyer lock
    // proposal in docs/PLAN.md §5.
    underwriterTiers: [
      {
        id: "auto",
        name: "Auto",
        summary: "Agent picks the best quote for the matched buyer",
        buyerLockPct: { min: 10, max: 30 },
      },
      {
        id: "sentinel",
        name: "Sentinel",
        summary: "Careful · salaried buyers only",
        buyerLockPct: { min: 10, max: 10 },
      },
      {
        id: "vanguard",
        name: "Vanguard",
        summary: "Balanced · salaried, settled & thin history",
        buyerLockPct: { min: 20, max: 20 },
      },
      {
        id: "alpha",
        name: "Alpha",
        summary: "Bold · widest buyer reach",
        buyerLockPct: { min: 30, max: 30 },
      },
    ],
  },
  limits: {
    sell: { minCrypto: 10, maxCrypto: 5000 },
    buy: { minInr: 1000, maxInr: 500000 },
  },
  orderDefaults: {
    side: "sell",
    buy: { fiatAmount: 9000 },
    sell: {
      cryptoAmount: 100,
      coverWindow: "90d",
      underwriter: "auto",
      premiumSource: "deduct",
      upiId: "rajesh@okhdfcbank",
    },
  },
  demoPreset: {
    buy: { fiatAmount: 45000 },
    sell: {
      cryptoAmount: 100,
      coverWindow: "90d",
      underwriter: "auto",
      premiumSource: "deduct",
      upiId: "rajesh@okhdfcbank",
    },
  },
  protocolMeta: {
    payoutSlaLabel: "4.2s Automated",
    x402QuoteFeeInr: 12,
    escrowNotice:
      "Escrow holds funds until the buyer settles INR via UPI with a matching payment reference.",
    hcsReceiptTx: "0x89ab10c4f829a21b",
    muleRejectionReason:
      "Buyer's account shows suspicious burst activity after dormancy. Cover refused to protect your bank account.",
  },
  helpSteps: [
    {
      title: "1. Create Protected Trade",
      description:
        "Enter the crypto amount you want to sell, your cover period, and your UPI ID to generate a buyer link.",
    },
    {
      title: "2. Buyer Verifies Bank Privacy-First",
      description:
        "The buyer proves clean funds in 60 seconds via zkTLS without exposing bank statements or balances.",
    },
    {
      title: "3. Lock Escrow & Get Covered",
      description:
        "Lock USDT once cover is approved. If a bank hold hits your UTR, Taint Zero pays upfront in 4.2s and handles recovery.",
    },
  ],
};

export const MOCK_MARKET_STATS: MarketOverviewStats = {
  activeCoverInr: 1550000,
  policiesMinted: 1842,
  payoutsInr: 2480000,
  avgPayoutSeconds: 4.2,
  quotesToday: 216,
  activeUnderwriters: 3,
};

export const MOCK_UNDERWRITERS: UnderwriterPool[] = [
  {
    id: "und-1",
    ens: "treasury.taintzero.eth",
    name: "Treasury Gate",
    posture: "Cautious",
    poolBalanceInr: 1550000,
    poolBalanceUsdc: 17222,
    atRiskInr: 310000,
    capInr: 1240000,
    lossRatio: 1.4,
    premiumsEarnedInr: 196500,
    claimsPaidInr: 25200,
    quotesToday: 64,
    pricingAccuracy: 99.1,
    reliability: 99.9,
    address: "0.0.481021",
    strategyBio:
      "Liquidity and spend gatekeeper. Reads live pool utilization U = Locked / TotalAssets, enforces the 80% stop-line, and gates x402 fraud-intel spend on ambiguous proofs.",
  },
  {
    id: "und-2",
    ens: "actuary.taintzero.eth",
    name: "Actuary Engine",
    posture: "Balanced",
    poolBalanceInr: 1550000,
    poolBalanceUsdc: 17222,
    atRiskInr: 310000,
    capInr: 1240000,
    lossRatio: 2.8,
    premiumsEarnedInr: 242000,
    claimsPaidInr: 42000,
    quotesToday: 82,
    pricingAccuracy: 97.4,
    reliability: 99.3,
    address: "0.0.481094",
    strategyBio:
      "Quantitative pricing engine. Calculates Rate = (PD × LGD) + (r_cap × U²) + M_base from signed Reclaim signals. Automatically declines quotes above the 10% risk cap.",
  },
  {
    id: "und-3",
    ens: "recovery.taintzero.eth",
    name: "Recovery Desk",
    posture: "Aggressive",
    poolBalanceInr: 1550000,
    poolBalanceUsdc: 17222,
    atRiskInr: 310000,
    capInr: 1240000,
    lossRatio: 5.2,
    premiumsEarnedInr: 178400,
    claimsPaidInr: 67000,
    quotesToday: 70,
    pricingAccuracy: 93.6,
    reliability: 98.7,
    address: "0.0.481210",
    strategyBio:
      "Subrogation and capital recovery desk. Pays sellers upfront in 4.2 seconds on proven bank holds, generates 20-day RBI dispute dossiers, and repays the pool when liens clear.",
  },
];

export const MOCK_FIRM_DEPARTMENTS: FirmDepartmentInfo[] = [
  {
    id: "dept-treasury",
    key: "treasury",
    ens: "treasury.taintzero.eth",
    name: "Treasury Gate",
    roleTag: "Liquidity & Spend",
    tagVariant: "success",
    summary:
      "Watches pool utilization U, enforces the 80% solvency stop-line, and gates paid x402 fraud-intel spend on ambiguous proofs.",
    strategyBio:
      "Capital guardian for the shared underwriting pool. Reads live utilization U before any quote is written, skips the $0.01 x402 intel check on verified salaried buyers to protect margin, and enforces per-trade caps on-chain.",
    address: "0.0.481021",
    stats: [
      {
        label: "Max pool utilization",
        value: "80%",
        bar: 80,
        hint: "Hard on-chain stop-line",
      },
      {
        label: "Shared pool liquidity",
        value: "₹15.5L",
        hint: "Unified underwriting balance sheet",
      },
      {
        label: "Auto-settle ceiling",
        value: "₹2,00,000",
        hint: "Above this enters human review",
      },
      {
        label: "x402 intel budget",
        value: "$0.50/day",
        hint: "Skipped on clean salaried proofs",
      },
    ],
    canDo: [
      "Inspect live pool utilization U = Locked / TotalAssets",
      "Trigger $0.01 x402 mule-intel checks only when salary == false",
      "Enforce per-trade limits and stop-lines on-chain",
    ],
    blockedOrCoSign: [
      "Cannot mint policies or override Actuary pricing",
      "Cannot spend x402 funds on verified salaried buyers",
      "Cannot withdraw LP principal or pause pool without co-sign",
    ],
    tools: [
      "inspect_pool_metrics",
      "check_utilization_stopline",
      "buy_x402_intel_if_ambiguous",
      "set_pool_limits",
      "log_hcs_clearance",
    ],
    x402Role:
      "Cost-aware buyer: skips $0.01 intel on clean salaried accounts and pays only on ambiguous proofs.",
  },
  {
    id: "dept-actuary",
    key: "actuary",
    ens: "actuary.taintzero.eth",
    name: "Actuary Engine",
    roleTag: "Pricing & Risk Cap",
    tagVariant: "brand",
    summary:
      "Prices every trade mathematically from attested buyer signals and live U², rejecting rented-mule risks above the 10% cap.",
    strategyBio:
      "Quantitative underwriter on the shared balance sheet. Computes Expected Loss (PD × LGD), dynamic capital lockup cost (r_cap × U²), and net platform margin from signed Reclaim attestations—never guessing or undercutting.",
    address: "0.0.481094",
    stats: [
      {
        label: "Base platform margin",
        value: "0.25%",
        hint: "Net margin routed on policy accept",
      },
      {
        label: "Capital curve (r_cap)",
        value: "1.0%",
        hint: "Scaled quadratically by U²",
      },
      {
        label: "On-chain risk cap",
        value: "10.0%",
        bar: 10,
        hint: "Quotes above cap auto-reject mules",
      },
      {
        label: "Net LGD range",
        value: "30%–50%",
        hint: "Loss net of subrogation recovery",
      },
    ],
    canDo: [
      "Compute PD × LGD + r_cap·U² + M_base from signed attestations",
      "Auto-offer cover for routine trades <= ₹2,00,000 within [0.1%, 10%]",
      "Reject rented-mule profiles when computed rate exceeds 10%",
    ],
    blockedOrCoSign: [
      "Cannot bypass 10% on-chain risk cap or 0.1% fee floor",
      "Cannot settle trades > ₹2,00,000 without Review-Before-Settle co-sign",
      "Cannot accept expired (>30m) or unverified Reclaim proofs",
    ],
    tools: [
      "verify_reclaim_attestation",
      "compute_actuarial_premium",
      "offer_guarded_cover",
      "reject_risk_cap",
      "log_hcs_math_trace",
    ],
    x402Role:
      "Consumes Treasury x402 anomaly flags on ambiguous accounts before locking final PD.",
    formulaNote: {
      equation: "Rate = (PD × LGD) + (r_cap × U²) + M_base",
      examples: [
        {
          label: "Clean Salaried (100 USDC / ₹9,000)",
          breakdown: "PD 0.5% × LGD 30% + U² cost 0.04% + Margin 0.25%",
          outcome: "0.44% · Approved",
          tone: "success",
        },
        {
          label: "Rented Mule (100 USDC / ₹9,000)",
          breakdown: "PD 28% × LGD 50% + U² & Margin 1.50%",
          outcome: "15.5% · Declined (>10% cap)",
          tone: "danger",
        },
      ],
    },
  },
  {
    id: "dept-recovery",
    key: "recovery",
    ens: "recovery.taintzero.eth",
    name: "Recovery Desk",
    roleTag: "Subrogation & Lien",
    tagVariant: "warning",
    summary:
      "Executes instant upfront payouts on proven bank holds, builds the 20-day RBI dossier, and routes recovered cash back to the pool.",
    strategyBio:
      "Capital recovery engine. Because bank liens lock seller funds for 3–6 months rather than destroying them permanently, Recovery pays the seller upfront in seconds on a verified HoldAttestation and takes subrogation rights to reclaim the cash later.",
    address: "0.0.481210",
    stats: [
      {
        label: "Upfront payout SLA",
        value: "4.2s",
        hint: "Settled on verified HoldAttestation",
      },
      {
        label: "RBI reply window",
        value: "20 days",
        hint: "Automated dossier & reminders",
      },
      {
        label: "Write-off quorum",
        value: "2-of-2",
        bar: 100,
        hint: "Bot + Human Guardian co-sign required",
      },
      {
        label: "Recovery return",
        value: "repay()",
        hint: "Repays cleared lien back to pool",
      },
    ],
    canDo: [
      "Verify HoldAttestation against policy UTR and trigger instant claim()",
      "Assemble and hash the 20-day RBI contestation evidence pack on HCS",
      "Return recovered funds into the pool via repay() once lien clears",
    ],
    blockedOrCoSign: [
      "Cannot pay duplicate holds or holds outside the policy period",
      "Cannot call writeOff() alone—requires Human Guardian co-signature",
      "Cannot release funds without a Reclaim-signed HoldAttestation",
    ],
    tools: [
      "verify_hold_attestation",
      "execute_claim_payout",
      "draft_rbi_contestation_letter",
      "record_subrogation_repay",
      "request_writeoff_cosign",
    ],
    x402Role:
      "Archives cryptographic evidence packets and subrogation traces without exposing PII on public topics.",
  },
];

export const MOCK_FIRM_GUARDRAIL_MATRIX: FirmGuardrailMatrix = {
  autonomous: {
    title: "Routine Flow · Auto-Settled Under Rules",
    description:
      "Pre-approved operations execute immediately when on-chain attestation and threshold checks pass.",
    rules: [
      "Actuary quotes and binds cover <= ₹2,00,000 when fee sits within 0.1%–10.0%",
      "Treasury approves capacity while live utilization U < 80%",
      "Escrow releases USDC automatically on verified both-sides payment_match",
      "Recovery triggers upfront claim() payout on verified HoldAttestation matching policy UTR",
    ],
  },
  reviewBeforeSettle: {
    title: "Sensitive Flow · Held for Review-Before-Settle",
    description:
      "High-impact capital decisions pause on-chain until a human guardian or second signer approves.",
    rules: [
      "Oversized policies (> ₹2,00,000) wait in pending approval before capital is reserved",
      "Permanent loss writeOff() after unrecovered cyber liens requires 2-of-2 human co-sign",
      "Emergency pool pause or stop-line parameter changes require multi-actor sign-off",
      "Any quote above 10% risk cap or with invalid/expired (>30m) Reclaim signature is blocked on-chain",
    ],
  },
};

export const MOCK_FIRM_FEED_TEASER: FirmFeedTeaserEvent[] = [
  {
    id: "FIRM-9115",
    tradeId: "TRD-9041",
    agentEns: "actuary.taintzero.eth",
    agentName: "Actuary Engine",
    amountInr: 9000,
    profileLabel: "Clean Salaried",
    decision: "Auto-Settled",
    rateLabel: "0.44%",
    time: "4s ago",
    approved: true,
  },
  {
    id: "FIRM-9114",
    tradeId: "TRD-9039",
    agentEns: "treasury.taintzero.eth",
    agentName: "Treasury + Actuary",
    amountInr: 120000,
    profileLabel: "Rented Mule",
    decision: "Declined (>10% cap)",
    rateLabel: "15.5%",
    time: "18s ago",
    approved: false,
  },
  {
    id: "FIRM-9112",
    tradeId: "TRD-8991",
    agentEns: "recovery.taintzero.eth",
    agentName: "Recovery Desk",
    amountInr: 50000,
    profileLabel: "Hold Proven",
    decision: "Claim Paid · Subrogation Active",
    time: "1m ago",
    approved: true,
  },
];

export const MOCK_AGENT_CAPABILITIES: Record<string, AgentCapabilityInfo> = {
  "treasury.taintzero.eth": {
    covers: [
      "Monitors shared pool utilization U < 80%",
      "Enforces ₹2,00,000 auto-approval ceiling",
      "Gates $0.01 x402 intel spend to protect margins",
    ],
    declines: [
      "Pool utilization above 80% stop-line",
      "Unbudgeted x402 spend on clean salaried proofs",
      "Unchecked capital withdrawals",
    ],
    tools: [
      "inspect_pool_metrics",
      "check_utilization_stopline",
      "buy_x402_intel_if_ambiguous",
      "set_pool_limits",
      "log_hcs_clearance",
    ],
    x402Role: "Cost-aware spend gate: skips x402 checks on clean proofs",
    hoverSummary: "Cautious · Stop-line 80% · Max Auto ₹2L",
  },
  "actuary.taintzero.eth": {
    covers: [
      "Clean salaried trades (0.44% baseline quote)",
      "Thin-history trades adjusted for variance (1.75%)",
      "Routine orders within [0.1%, 10.0%] bounds",
    ],
    declines: [
      "Computed premium rate exceeding 10% risk cap",
      "Rented mule burst inflows after dormancy",
      "Invalid or expired (>30m) Reclaim bank proofs",
    ],
    tools: [
      "verify_reclaim_attestation",
      "compute_actuarial_premium",
      "offer_guarded_cover",
      "reject_risk_cap",
      "log_hcs_math_trace",
    ],
    x402Role: "Consumes Treasury x402 intel on ambiguous proofs",
    hoverSummary: "Balanced · Actuarial formula · 10% risk cap",
  },
  "recovery.taintzero.eth": {
    covers: [
      "Instant upfront payout on verified HoldAttestation (4.2s)",
      "20-day automated RBI legal dispute dossiers",
      "Subrogation debt tracking and pool repayment",
    ],
    declines: [
      "Unverified or duplicate bank hold claims",
      "Hold references outside policy cover window",
      "Unilateral debt write-offs without human co-sign",
    ],
    tools: [
      "verify_hold_attestation",
      "execute_claim_payout",
      "draft_rbi_contestation_letter",
      "record_subrogation_repay",
      "request_writeoff_cosign",
    ],
    x402Role: "Archives cryptographic subrogation trails on HCS",
    hoverSummary: "Aggressive · Upfront 4.2s payout · Subrogation repay",
  },
};

export const MOCK_PROOFS: Record<string, ProofRecord> = {
  "ZKTLS-HDFC-9941": {
    code: "ZKTLS-HDFC-9941",
    label: "Clean Salaried (Rohan Verma)",
    bank: "HDFC Bank (Attested)",
    holder: "Rohan Verma",
    expiresInDays: 28,
    title: "Clean Salaried (94/100)",
    subtitle: "ZKTLS-HDFC-9941 • 3.2y age • Salary verified",
    badge: "Clean",
    badgeTone: "success",
    iconText: "CL",
    score: 94,
    accountAgeYears: 3.2,
    seasoningDays: 45,
    hasSalaryCredits: true,
    outflowVelocity24h: 1,
    tier: "Clean Salaried",
    valid: true,
  },
  "ZKTLS-ICICI-4412": {
    code: "ZKTLS-ICICI-4412",
    label: "Thin History (Ananya Kapoor)",
    bank: "ICICI Bank (Attested)",
    holder: "Ananya Kapoor",
    expiresInDays: 21,
    title: "Thin History (68/100)",
    subtitle: "ZKTLS-ICICI-4412 • 0.9y age • 14d seasoned",
    badge: "Thin",
    badgeTone: "warning",
    iconText: "TH",
    score: 68,
    accountAgeYears: 0.9,
    seasoningDays: 14,
    hasSalaryCredits: false,
    outflowVelocity24h: 2,
    tier: "Thin history",
    valid: true,
  },
  "ZKTLS-RENTED-MULE": {
    code: "ZKTLS-RENTED-MULE",
    label: "Rented Mule Trap (Vikas Sharma)",
    bank: "Axis Bank (Attested)",
    holder: "Vikas Sharma",
    expiresInDays: 6,
    title: "Rented Aged Account (24/100)",
    subtitle: "ZKTLS-RENTED-MULE • 4.5y age • Sudden 14x velocity surge",
    badge: "Rented Mule",
    badgeTone: "danger",
    iconText: "ML",
    score: 24,
    accountAgeYears: 4.5,
    seasoningDays: 1,
    hasSalaryCredits: false,
    outflowVelocity24h: 14,
    tier: "Mule-like",
    valid: false,
  },
};

/** Buyer listings the matching agent returns for an open sell order. Mule proofs never list. */
export const MOCK_MATCHED_BUYERS: MatchedBuyer[] = [
  {
    listingId: "LST-2041",
    displayName: "Rohan V.",
    bank: "HDFC Bank",
    riskGroup: "Salaried",
    maxInr: 250000,
    passportCode: "ZKTLS-HDFC-9941",
    verifiedAgo: "2m ago",
    indicativeFeePct: 0.44,
  },
  {
    listingId: "LST-2057",
    displayName: "Ananya K.",
    bank: "ICICI Bank",
    riskGroup: "Thin",
    maxInr: 60000,
    passportCode: "ZKTLS-ICICI-4412",
    verifiedAgo: "9m ago",
    indicativeFeePct: 1.75,
  },
];

export const MOCK_DECISIONS: DecisionEvent[] = [
  {
    id: "DEC-9115",
    time: "4s ago",
    timestamp: Date.now() - 4000,
    event: "Quote",
    agentEns: "actuary.taintzero.eth",
    agentName: "Actuary Engine",
    posture: "Balanced",
    tradeId: "TRD-9041",
    amountInr: 9000,
    amountUsdt: 100.0,
    buyerProfile: "Clean Salaried",
    feePct: 0.44,
    feeInr: 40,
    reason:
      "Actuarial math: (PD 0.5% × LGD 30%) + (1% × U² 0.04) + Margin 0.25% = 0.44%. Treasury skipped $0.01 x402 check (salary == true). Auto-settled within guardrails.",
    txHash: "0xccddeeff00112233",
    riskBreakdown: {
      accountAgeYears: 3.2,
      seasoningDays: 45,
      hasSalaryCredits: true,
      outflowVelocity24h: 1,
      score: 94,
    },
    guardrailChecks: [
      {
        name: "Auto-Approve Limit",
        limit: "<= ₹2,00,000",
        actual: "₹9,000",
        passed: true,
      },
      { name: "Risk Cap", limit: "<= 10.0%", actual: "0.44%", passed: true },
      {
        name: "x402 Spend Gate",
        limit: "Skip on salary",
        actual: "Skipped ($0.00)",
        passed: true,
      },
    ],
    toolTrace: [
      "read_zk_pass(ZKTLS-HDFC-9941)",
      "treasury_check_utilization(U: 20%) -> Clear, skipped x402",
      "compute_actuarial_premium() -> 0.44%",
      "verify_guardrails(cap: 10%, auto_limit: ₹2,00,000) -> Pass",
      "publish_hcs_quote(seq: 489201)",
    ],
    hcsSequenceNumber: 489201,
    hcsTopicId: "0.0.490120",
  },
  {
    id: "DEC-9114",
    time: "18s ago",
    timestamp: Date.now() - 18000,
    event: "Decline",
    agentEns: "treasury.taintzero.eth",
    agentName: "Treasury Gate",
    posture: "Cautious",
    tradeId: "TRD-9039",
    amountInr: 120000,
    amountUsdt: 1333.33,
    buyerProfile: "Rented Mule",
    feePct: 15.5,
    reason:
      "Treasury bought $0.01 x402 mule intel after salary == false: 4.5y age with 14 rapid micro-deposits after 6m dormancy. Actuary computed 15.5% (> 10.0% risk cap) and blocked trade.",
    guardrails: ["Mule velocity", "Risk cap exceeded"],
    txHash: "0x33cf20a914de419e",
    riskBreakdown: {
      accountAgeYears: 4.5,
      seasoningDays: 1,
      hasSalaryCredits: false,
      outflowVelocity24h: 14,
      score: 24,
    },
    guardrailChecks: [
      { name: "Exposure Cap", limit: "< 80%", actual: "20.0%", passed: true },
      {
        name: "x402 Fraud Intel",
        limit: "Bought $0.01",
        actual: "Dormancy Burst",
        passed: false,
      },
      {
        name: "On-Chain Risk Cap",
        limit: "<= 10.0%",
        actual: "15.5%",
        passed: false,
      },
    ],
    toolTrace: [
      "read_zk_pass(ZKTLS-RENTED-MULE)",
      "buy_x402_intel(fee: $0.01) -> AnomalyConfirmed",
      "compute_actuarial_premium() -> 15.5%",
      "reject_risk_cap(exceeds_10_percent) -> Declined",
      "publish_hcs_decline(seq: 489200)",
    ],
    hcsSequenceNumber: 489200,
    hcsTopicId: "0.0.490120",
  },
  {
    id: "DEC-9113",
    time: "42s ago",
    timestamp: Date.now() - 42000,
    event: "Policy minted",
    agentEns: "actuary.taintzero.eth",
    agentName: "Actuary Engine",
    posture: "Balanced",
    tradeId: "TRD-9040",
    amountInr: 45000,
    amountUsdt: 500.0,
    buyerProfile: "Thin history",
    feePct: 1.75,
    feeInr: 788,
    reason:
      "Thin-history account: Treasury bought $0.01 x402 intel (clear) and verified U < 80%. Actuarial formula priced spread at 1.75% and bound policy.",
    txHash: "0x12ea5098ff4178cc",
    riskBreakdown: {
      accountAgeYears: 0.9,
      seasoningDays: 14,
      hasSalaryCredits: false,
      outflowVelocity24h: 2,
      score: 68,
    },
    guardrailChecks: [
      { name: "Exposure Cap", limit: "< 80%", actual: "20.0%", passed: true },
      {
        name: "x402 Fraud Intel",
        limit: "Bought $0.01",
        actual: "Clear",
        passed: true,
      },
    ],
    toolTrace: [
      "buy_x402_intel(fee: $0.01) -> Clear",
      "compute_actuarial_premium() -> 1.75%",
      "mint_policy_nft(0.0.490120/8814)",
    ],
    hcsSequenceNumber: 489199,
    hcsTopicId: "0.0.490120",
  },
  {
    id: "DEC-9112",
    time: "1m ago",
    timestamp: Date.now() - 65000,
    event: "Payout",
    agentEns: "recovery.taintzero.eth",
    agentName: "Recovery Desk",
    posture: "Aggressive",
    tradeId: "TRD-8991",
    amountInr: 50000,
    amountUsdt: 555.56,
    payoutInr: 50000,
    buyerProfile: "Mule-like",
    reason:
      "Cybercell lien verified via Reclaim HoldAttestation. 4.2s upfront USDC payout released to seller wallet; 20-day RBI subrogation recovery active.",
    txHash: "0xfe89a024cb5110aa",
    riskBreakdown: {
      accountAgeYears: 0.1,
      seasoningDays: 0,
      hasSalaryCredits: false,
      outflowVelocity24h: 30,
      score: 15,
    },
    guardrailChecks: [
      {
        name: "Policy Status",
        limit: "Active",
        actual: "Active",
        passed: true,
      },
      {
        name: "Hold ID Unclaimed",
        limit: "True",
        actual: "True",
        passed: true,
      },
      {
        name: "Lien Time In Window",
        limit: "In Cover Window",
        actual: "Matched",
        passed: true,
      },
    ],
    toolTrace: [
      "verify_reclaim_hold_attestation(HOLD-HDFC-882109)",
      "check_unclaimed_registry() -> Valid",
      "execute_usdc_payout(to: 0.0.482910, amount: 555.56 USDC)",
      "generate_rbi_evidence_dossier()",
    ],
    hcsSequenceNumber: 489198,
    hcsTopicId: "0.0.490120",
  },
];

export const MOCK_X402_CHECKS: X402CheckItem[] = [
  {
    id: "X402-104",
    time: "1m ago",
    requester: "treasury.taintzero.eth",
    sellerAgent: "forensics.taintzero.eth",
    feeInr: 1,
    tier: "Rented Mule",
    txHash: "0x89ab10c4f829a21b",
    anomalyDetected: true,
  },
  {
    id: "X402-103",
    time: "4m ago",
    requester: "treasury.taintzero.eth",
    sellerAgent: "forensics.taintzero.eth",
    feeInr: 1,
    tier: "Thin history",
    txHash: "0x33cf20a914de419e",
    anomalyDetected: false,
  },
  {
    id: "X402-102",
    time: "9m ago",
    requester: "treasury.taintzero.eth",
    sellerAgent: "forensics.taintzero.eth",
    feeInr: 1,
    tier: "Thin history",
    txHash: "0x12ea5098ff4178cc",
    anomalyDetected: false,
  },
];

export const MOCK_DEMO_ACCOUNTS: DemoAccountRecord[] = [
  {
    id: "0.0.482910",
    role: "seller",
    label: "Seller (Rajesh Kumar)",
    legalName: "Rajesh Kumar",
    usdtBalance: "1,420.50 USDT",
    usdcBalance: "250.00 USDC",
  },
  {
    id: "0.0.491022",
    role: "buyer",
    label: "Buyer (Ananya Kapoor)",
    legalName: "Ananya Kapoor",
    usdtBalance: "840.00 USDT",
    usdcBalance: "0.00 USDC",
  },
];

/** A liquidity provider's stake. Earnings accrue from `since` at the pool APY. */
export interface MockPoolStake {
  depositedUsdc: number;
  settledEarnedUsdc: number;
  since: number;
}

export interface MockPoolState {
  totalDepositsUsdc: number;
  reservedUsdc: number;
  premiums30dUsdc: number;
  claimsPaid30dUsdc: number;
  riskCaps: PoolRiskCap[];
  stakes: Record<string, MockPoolStake>;
}

interface TaintZeroMockStore {
  pool: MockPoolState;
  trades: TradeRecord[];
  quotes: QuoteRecord[];
  policies: PolicyRecord[];
  claims: ClaimRecord[];
  guardrailsByPool: Record<string, PoolGuardrailConfig>;
  approvals: ApprovalRequestItem[];
  notifications: AccountNotificationItem[];
  accountState: {
    activeAccountId: string;
    roles: string[];
    tokens: TokenAssociationRecord[];
    legalName: string;
    coverWindow: string;
  };
}

function createInitialMockStore(): TaintZeroMockStore {
  return {
    pool: {
      totalDepositsUsdc: 51666,
      reservedUsdc: 10333,
      premiums30dUsdc: 508,
      claimsPaid30dUsdc: 278,
      riskCaps: [
        {
          insurer: "sentinel",
          name: "Sentinel",
          stopLinePct: 60,
          perTradeLimitInr: 200000,
          utilizationPct: 14,
        },
        {
          insurer: "vanguard",
          name: "Vanguard",
          stopLinePct: 75,
          perTradeLimitInr: 250000,
          utilizationPct: 22,
        },
        {
          insurer: "alpha",
          name: "Alpha",
          stopLinePct: 85,
          perTradeLimitInr: 300000,
          utilizationPct: 31,
        },
      ],
      stakes: {},
    },
    trades: [
      {
        id: "TRD-9041",
        side: "sell",
        sellerId: "0.0.482910",
        sellerName: "Rajesh Kumar",
        buyer: "Awaiting buyer",
        buyerEns: "",
        amountInr: 9000,
        amountUsdt: 100.0,
        tokenSymbol: "USDT",
        rate: 90,
        coverWindow: "90d",
        status: "Awaiting Bank Check",
        action: "Verify bank",
        createdAt: Date.now() - 120000,
        updated: "2m ago",
        upiId: "rajesh@okhdfcbank",
        upiReference: "TRD-9041-TAINTZERO",
      },
      {
        id: "TRD-9040",
        side: "sell",
        sellerId: "0.0.482910",
        sellerName: "Rajesh Kumar",
        buyerId: "0.0.491022",
        buyer: "Ananya Kapoor",
        buyerEns: "ananya.eth",
        amountInr: 45000,
        amountUsdt: 500.0,
        tokenSymbol: "USDT",
        rate: 90,
        coverWindow: "90d",
        passportCode: "ZKTLS-ICICI-4412",
        outcome: "approved",
        quoteFeePct: 1.75,
        quoteFeeInr: 788,
        quoteSummary: "Verified bank account (thin history)",
        status: "Escrow Locked",
        action: "Pay INR via UPI",
        createdAt: Date.now() - 360000,
        updated: "6m ago",
        upiId: "rajesh@okhdfcbank",
        upiReference: "TRD-9040-TAINTZERO",
        policyId: "POL-8814",
        upiPaid: false,
      },
      {
        id: "TRD-8952",
        side: "sell",
        sellerId: "0.0.482910",
        sellerName: "Rajesh Kumar",
        buyerId: "0.0.491022",
        buyer: "Ananya Kapoor",
        buyerEns: "ananya.eth",
        amountInr: 250000,
        amountUsdt: 2777.78,
        tokenSymbol: "USDT",
        rate: 90,
        coverWindow: "90d",
        passportCode: "ZKTLS-ICICI-4412",
        outcome: "pending_review",
        quoteFeePct: 2.1,
        quoteFeeInr: 5250,
        quoteSummary:
          "Trades over ₹2,00,000 require a human risk review before cover activates.",
        status: "Pending Approval",
        action: "Pending review",
        createdAt: Date.now() - 540000,
        updated: "9m ago",
        upiId: "rajesh@okhdfcbank",
        upiReference: "TRD-8952-TAINTZERO",
      },
      {
        id: "TRD-9038",
        side: "sell",
        sellerId: "0.0.482910",
        sellerName: "Rajesh Kumar",
        buyerId: "0.0.491022",
        buyer: "Ananya Kapoor",
        buyerEns: "ananya.eth",
        amountInr: 25000,
        amountUsdt: 277.78,
        tokenSymbol: "USDT",
        rate: 90,
        coverWindow: "90d",
        passportCode: "ZKTLS-ICICI-4412",
        outcome: "approved",
        quoteFeePct: 1.75,
        quoteFeeInr: 438,
        quoteSummary: "Verified bank account (thin history)",
        status: "Claim Paid",
        action: "View dispute letter",
        createdAt: Date.now() - 840000,
        updated: "14m ago",
        upiId: "rajesh@okhdfcbank",
        upiReference: "TRD-9038-TAINTZERO",
        utrMasked: "••••4419",
        policyId: "POL-8815",
        claimId: "CLM-401",
        holdId: "HOLD-HDFC-882109",
        upiPaid: true,
        usdtReleased: true,
        freezeDetected: true,
      },
      {
        id: "TRD-9039",
        side: "sell",
        sellerId: "0.0.482910",
        sellerName: "Rajesh Kumar",
        buyer: "Vikas Sharma",
        buyerEns: "vikas.eth",
        amountInr: 120000,
        amountUsdt: 1333.33,
        tokenSymbol: "USDT",
        rate: 90,
        coverWindow: "90d",
        passportCode: "ZKTLS-RENTED-MULE",
        outcome: "blocked",
        blockReason:
          "Buyer's account shows suspicious burst activity after dormancy. Cover refused to protect your bank account.",
        status: "Blocked",
        action: "Close trade",
        createdAt: Date.now() - 1800000,
        updated: "30m ago",
        upiId: "rajesh@okhdfcbank",
        upiReference: "TRD-9039-TAINTZERO",
      },
    ],
    quotes: [
      {
        id: "QUO-9040-1",
        tradeId: "TRD-9040",
        agentEns: "actuary.taintzero.eth",
        agentName: "Actuary Engine",
        posture: "Balanced",
        feePct: 1.75,
        feeInr: 788,
        coverAmountInr: 45000,
        expirySeconds: 480,
        reason:
          "Actuarial formula priced thin-history account at 1.75% after clean x402 check.",
        guardrails: [
          "Rate Bound: Pass (0.1%–10%)",
          "Auto-Approve: Pass (<= ₹2L)",
        ],
        isBestPrice: true,
        status: "Quoted",
        txHash: "0x91aa4021bb3399de",
      },
    ],
    policies: [
      {
        id: "POL-8814",
        policyNftId: "0.0.490120/8814",
        tradeId: "TRD-9040",
        coveredAmountInr: 45000,
        coveredAmountUsdt: 500.0,
        premiumPaidInr: 788,
        premiumPct: 1.75,
        underwriters: ["Actuary Engine"],
        status: "Active",
        coverPeriod: "90d",
        expiresAt: Date.now() + 7776000000,
        collateral: "Locked",
        txHash: "0x91aa4021bb3399de",
      },
      {
        id: "POL-8815",
        policyNftId: "0.0.490120/8815",
        tradeId: "TRD-9038",
        coveredAmountInr: 25000,
        coveredAmountUsdt: 277.78,
        premiumPaidInr: 438,
        premiumPct: 1.75,
        underwriters: ["Actuary Engine"],
        status: "Claimed",
        coverPeriod: "90d",
        expiresAt: Date.now() + 7776000000,
        collateral: "Released",
        txHash: "0x12ea5098ff4178cc",
      },
    ],
    claims: [
      {
        id: "CLM-401",
        policyId: "POL-8815",
        tradeId: "TRD-9038",
        holdId: "HOLD-HDFC-882109",
        upiReference: "TRD-9038-TAINTZERO",
        frozenAmountInr: 25000,
        payoutInr: 25000,
        timeToPayoutSeconds: 4.2,
        evidenceHash: "0xfe89a024cb5110aa",
        heldFundsStatus: "Still held",
        nextDeadline: "18 days remaining",
        status: "Paid",
        createdAt: Date.now() - 65000,
        txHash: "0xfe89a024cb5110aa",
      },
    ],
    guardrailsByPool: {
      "treasury.taintzero.eth": {
        exposureCapPct: 80,
        perTradeLimitInr: 200000,
        feeFloorPct: 0.1,
        paused: false,
      },
      "actuary.taintzero.eth": {
        exposureCapPct: 80,
        perTradeLimitInr: 200000,
        feeFloorPct: 0.25,
        paused: false,
      },
      "recovery.taintzero.eth": {
        exposureCapPct: 80,
        perTradeLimitInr: 200000,
        feeFloorPct: 0.25,
        paused: false,
      },
    },
    approvals: [
      {
        id: "APR-8952",
        kind: "oversized_trade",
        tradeId: "TRD-8952",
        amountInr: 250000,
        buyerProfile: "Thin history",
        proposedPct: 2.1,
        proposedFeeInr: 5250,
        reason: "Requested cover exceeds automated ₹2,00,000 limit.",
        status: "pending",
      },
      {
        id: "APR-8991",
        kind: "writeoff",
        tradeId: "TRD-8991",
        amountInr: 50000,
        buyerProfile: "Mule-like",
        proposedPct: 100,
        proposedFeeInr: 50000,
        reason:
          "20-day RBI lien unrecovered; requires 2-of-2 guardian write-off.",
        status: "pending",
      },
    ],
    notifications: [
      {
        id: "notif-1",
        title: "Trade Ready",
        message: "TRD-9041 is waiting for buyer bank verification.",
        time: "2m ago",
        type: "quote",
        href: "/trades/TRD-9041",
        read: false,
      },
      {
        id: "notif-2",
        title: "Claim Paid",
        message: "₹25,000 paid out upfront on TRD-9038.",
        time: "14m ago",
        type: "freeze",
        href: "/trades/TRD-9038",
        read: false,
      },
    ],
    accountState: {
      activeAccountId: "0.0.482910",
      roles: ["seller", "buyer"],
      tokens: [
        {
          symbol: "USDT",
          tokenId: "0.0.481900",
          associated: true,
          balance: "1,420.50 USDT",
        },
        {
          symbol: "USDC",
          tokenId: "0.0.481901",
          associated: true,
          balance: "250.00 USDC",
        },
      ],
      legalName: "Rajesh Kumar",
      coverWindow: "90d",
    },
  };
}

const globalForStore = globalThis as typeof globalThis & {
  __taintZeroMockStore?: TaintZeroMockStore;
};

const store: TaintZeroMockStore =
  globalForStore.__taintZeroMockStore ??
  (globalForStore.__taintZeroMockStore = createInitialMockStore());
// A store cached by an older dev-server build may predate newer slices.
store.pool ??= createInitialMockStore().pool;

export const MOCK_TRADES = store.trades;
export const MOCK_QUOTES = store.quotes;
export const MOCK_POLICIES = store.policies;
export const MOCK_CLAIMS = store.claims;
export const MOCK_GUARDRAILS_BY_POOL = store.guardrailsByPool;
export const MOCK_APPROVAL_REQUESTS = store.approvals;
export const MOCK_NOTIFICATIONS = store.notifications;
export const MOCK_ACCOUNT_STATE = store.accountState;
export const MOCK_POOL = store.pool;

export function evaluateFirmUnderwriting(
  trade: TradeRecord,
  proof: ProofRecord,
): void {
  trade.passportCode = proof.code;
  trade.buyer = proof.holder;
  trade.updated = "Just now";

  if (!proof.valid) {
    trade.outcome = "blocked";
    trade.status = "Blocked";
    trade.action = "Close trade";
    trade.blockReason =
      "Buyer's account shows suspicious burst activity after dormancy. Cover refused to protect your bank account.";

    MOCK_X402_CHECKS.unshift({
      id: `X402-${Math.floor(200 + Math.random() * 800)}`,
      time: "Just now",
      requester: "treasury.taintzero.eth",
      sellerAgent: "forensics.taintzero.eth",
      feeInr: 1,
      tier: "Rented Mule",
      txHash: "0x89ab10c4f829a21b",
      anomalyDetected: true,
    });

    MOCK_DECISIONS.unshift({
      id: `DEC-${Math.floor(9200 + Math.random() * 799)}`,
      time: "Just now",
      timestamp: Date.now(),
      event: "Decline",
      agentEns: "treasury.taintzero.eth",
      agentName: "Treasury Gate",
      posture: "Cautious",
      tradeId: trade.id,
      amountInr: trade.amountInr,
      amountUsdt: trade.amountUsdt,
      buyerProfile: proof.tier,
      feePct: 15.5,
      reason:
        "Treasury bought $0.01 x402 mule intel after salary == false. Actuary computed 15.5% (> 10.0% on-chain risk cap) and blocked trade.",
      guardrails: ["Mule velocity", "Risk cap exceeded"],
      txHash: "0x33cf20a914de419e",
      riskBreakdown: {
        accountAgeYears: proof.accountAgeYears,
        seasoningDays: proof.seasoningDays,
        hasSalaryCredits: proof.hasSalaryCredits,
        outflowVelocity24h: proof.outflowVelocity24h,
        score: proof.score,
      },
      guardrailChecks: [
        { name: "Exposure Cap", limit: "< 80%", actual: "20.0%", passed: true },
        {
          name: "x402 Fraud Intel",
          limit: "Bought $0.01",
          actual: "Dormancy Burst",
          passed: false,
        },
        {
          name: "On-Chain Risk Cap",
          limit: "<= 10.0%",
          actual: "15.5%",
          passed: false,
        },
      ],
      toolTrace: [
        `read_zk_pass(${proof.code})`,
        "buy_x402_intel(fee: $0.01) -> AnomalyConfirmed",
        "compute_actuarial_premium() -> 15.5%",
        "reject_risk_cap(exceeds_10_percent) -> Declined",
      ],
      hcsSequenceNumber: 489210 + MOCK_DECISIONS.length,
      hcsTopicId: "0.0.490120",
    });
    return;
  }

  const isSalaried = proof.hasSalaryCredits;
  if (!isSalaried) {
    MOCK_X402_CHECKS.unshift({
      id: `X402-${Math.floor(200 + Math.random() * 800)}`,
      time: "Just now",
      requester: "treasury.taintzero.eth",
      sellerAgent: "forensics.taintzero.eth",
      feeInr: 1,
      tier: proof.tier,
      txHash: "0x33cf20a914de419e",
      anomalyDetected: false,
    });
  }

  if (trade.amountInr > 200000) {
    const feePct = isSalaried ? 0.65 : 2.1;
    const feeInr = Math.round(trade.amountInr * (feePct / 100));

    trade.outcome = "pending_review";
    trade.status = "Pending Approval";
    trade.action = "Pending review";
    trade.quoteFeePct = feePct;
    trade.quoteFeeInr = feeInr;
    trade.quoteSummary =
      "Trades over ₹2,00,000 require a human risk review before cover activates.";

    const existingApproval = MOCK_APPROVAL_REQUESTS.find(
      (a) => a.tradeId === trade.id && a.status === "pending",
    );
    if (!existingApproval) {
      MOCK_APPROVAL_REQUESTS.unshift({
        id: `APR-${trade.id.replace("TRD-", "")}`,
        kind: "oversized_trade",
        tradeId: trade.id,
        amountInr: trade.amountInr,
        buyerProfile: proof.tier,
        proposedPct: feePct,
        proposedFeeInr: feeInr,
        reason: "Requested cover exceeds automated ₹2,00,000 limit.",
        status: "pending",
      });
    }

    MOCK_DECISIONS.unshift({
      id: `DEC-${Math.floor(9200 + Math.random() * 799)}`,
      time: "Just now",
      timestamp: Date.now(),
      event: "Approval requested",
      agentEns: "treasury.taintzero.eth",
      agentName: "Treasury Gate",
      posture: "Cautious",
      tradeId: trade.id,
      amountInr: trade.amountInr,
      amountUsdt: trade.amountUsdt,
      buyerProfile: proof.tier,
      feePct,
      feeInr,
      reason: `Order exceeds ₹2,00,000 auto-settle limit. Held in Bloxchain Review-Before-Settle queue at ${feePct}% proposed rate.`,
      txHash: "0x89ab10c4f829a21b",
      riskBreakdown: {
        accountAgeYears: proof.accountAgeYears,
        seasoningDays: proof.seasoningDays,
        hasSalaryCredits: proof.hasSalaryCredits,
        outflowVelocity24h: proof.outflowVelocity24h,
        score: proof.score,
      },
      guardrailChecks: [
        {
          name: "Auto-Approve Limit",
          limit: "<= ₹2,00,000",
          actual: `₹${trade.amountInr.toLocaleString("en-IN")}`,
          passed: false,
        },
        {
          name: "Risk Cap",
          limit: "<= 10.0%",
          actual: `${feePct}%`,
          passed: true,
        },
      ],
      toolTrace: [
        `read_zk_pass(${proof.code})`,
        `compute_actuarial_premium() -> ${feePct}%`,
        "pause_for_cosign(ReviewBeforeSettle)",
      ],
      hcsSequenceNumber: 489210 + MOCK_DECISIONS.length,
      hcsTopicId: "0.0.490120",
    });
    return;
  }

  const feePct = isSalaried ? 0.44 : 1.75;
  const feeInr = Math.round(trade.amountInr * (feePct / 100));

  trade.outcome = "approved";
  trade.status = "Quote Ready";
  trade.action = "Lock escrow";
  trade.quoteFeePct = feePct;
  trade.quoteFeeInr = feeInr;
  trade.quoteSummary = isSalaried
    ? "Established salaried account"
    : "Verified bank account (thin history)";

  MOCK_QUOTES.unshift({
    id: `QUO-${trade.id}-1`,
    tradeId: trade.id,
    agentEns: "actuary.taintzero.eth",
    agentName: "Actuary Engine",
    posture: "Balanced",
    feePct,
    feeInr,
    coverAmountInr: trade.amountInr,
    expirySeconds: 480,
    reason: isSalaried
      ? "Actuarial formula: (PD 0.5% × LGD 30%) + (1% × U² 0.04) + Margin 0.25% = 0.44%."
      : "Actuarial formula: (PD 4.0% × LGD 30%) + (1% × U² 0.04) + Margin 0.51% = 1.75%.",
    guardrails: ["Rate Bound: Pass (0.1%–10%)", "Auto-Approve: Pass (<= ₹2L)"],
    isBestPrice: true,
    status: "Quoted",
    txHash: "0xccddeeff00112233",
  });

  MOCK_DECISIONS.unshift({
    id: `DEC-${Math.floor(9200 + Math.random() * 799)}`,
    time: "Just now",
    timestamp: Date.now(),
    event: "Quote",
    agentEns: "actuary.taintzero.eth",
    agentName: "Actuary Engine",
    posture: "Balanced",
    tradeId: trade.id,
    amountInr: trade.amountInr,
    amountUsdt: trade.amountUsdt,
    buyerProfile: proof.tier,
    feePct,
    feeInr,
    reason: isSalaried
      ? `Actuarial math: (PD 0.5% × LGD 30%) + (1% × U² 0.04) + Margin 0.25% = 0.44%. Treasury skipped $0.01 x402 check (salary == true).`
      : `Actuarial math: (PD 4.0% × LGD 30%) + (1% × U² 0.04) + Margin 0.51% = 1.75%. Treasury bought $0.01 x402 intel (clear).`,
    txHash: "0xccddeeff00112233",
    riskBreakdown: {
      accountAgeYears: proof.accountAgeYears,
      seasoningDays: proof.seasoningDays,
      hasSalaryCredits: proof.hasSalaryCredits,
      outflowVelocity24h: proof.outflowVelocity24h,
      score: proof.score,
    },
    guardrailChecks: [
      {
        name: "Auto-Approve Limit",
        limit: "<= ₹2,00,000",
        actual: `₹${trade.amountInr.toLocaleString("en-IN")}`,
        passed: true,
      },
      {
        name: "Risk Cap",
        limit: "<= 10.0%",
        actual: `${feePct}%`,
        passed: true,
      },
      {
        name: "x402 Spend Gate",
        limit: isSalaried ? "Skip on salary" : "Check on thin",
        actual: isSalaried ? "Skipped ($0.00)" : "Bought ($0.01)",
        passed: true,
      },
    ],
    toolTrace: [
      `read_zk_pass(${proof.code})`,
      isSalaried
        ? "treasury_check_utilization(U: 20%) -> Clear, skipped x402"
        : "buy_x402_intel(fee: $0.01) -> Clear",
      `compute_actuarial_premium() -> ${feePct}%`,
      "publish_hcs_quote()",
    ],
    hcsSequenceNumber: 489210 + MOCK_DECISIONS.length,
    hcsTopicId: "0.0.490120",
  });
}
