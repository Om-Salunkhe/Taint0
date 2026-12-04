import type {
  AgentCapabilityInfo,
  DecisionEvent,
  MarketOverviewStats,
  UnderwriterPool,
} from "./market";

export interface DemoAccountRecord {
  id: string;
  role: "seller" | "buyer";
  label: string;
  legalName: string;
  usdtBalance: string;
  usdcBalance: string;
}

export interface TokenAssociationRecord {
  symbol: "USDT" | "USDC";
  tokenId: string;
  associated: boolean;
  balance: string;
}

export interface AccountNotificationItem {
  id: string;
  title: string;
  message: string;
  time: string;
  type: "quote" | "payment" | "freeze" | "expiry" | "general";
  href?: string;
  read: boolean;
}

export interface AccountStateResponse {
  activeAccount: DemoAccountRecord;
  demoAccounts: DemoAccountRecord[];
  roles: string[];
  tokens: TokenAssociationRecord[];
  legalName: string;
  coverWindow: string;
  notifications: AccountNotificationItem[];
}

export interface PoolGuardrailConfig {
  exposureCapPct: number;
  perTradeLimitInr: number;
  feeFloorPct: number;
  paused: boolean;
}

export interface ApprovalRequestItem {
  id: string;
  kind: "oversized_trade" | "writeoff";
  tradeId: string;
  amountInr: number;
  buyerProfile: string;
  proposedPct: number;
  proposedFeeInr: number;
  reason: string;
  status: "pending" | "approved" | "rejected";
}

export interface FirmPoolHealth {
  sharedPoolInr: number;
  utilizationPct: number;
  maxUtilizationPct: number;
  pendingReviews: number;
  x402Spend24hUsd: number;
}

export interface X402CheckItem {
  id: string;
  time: string;
  requester: string;
  sellerAgent: string;
  feeInr: number;
  tier: string;
  txHash: string;
  anomalyDetected: boolean;
}

export interface AgentsDashboardResponse {
  pools: UnderwriterPool[];
  decisions: DecisionEvent[];
  guardrailsByPool: Record<string, PoolGuardrailConfig>;
  capabilitiesByPool: Record<string, AgentCapabilityInfo>;
  approvals: ApprovalRequestItem[];
  poolHealth: FirmPoolHealth;
  x402Checks: X402CheckItem[];
  x402TotalEarnedInr: number;
  hcsStatusLabel: string;
  stats: MarketOverviewStats;
}

export interface LimitsResponse {
  liveOnTestnet: string[];
  simulatedItems: string[];
  architectureSummary: string;
}
