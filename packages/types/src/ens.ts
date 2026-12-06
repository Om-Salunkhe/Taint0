/** One agent's ENS identity as the agents verified it (agents API `GET /ens`). */
export interface EnsOwnedAccount {
  chainId: number;
  address: string;
  verified: boolean;
  expiresAt?: number;
  reason?: string;
}

export interface EnsAgentIdentity {
  name: string;
  resolves: boolean;
  hederaAddress?: string;
  ownedAccounts: EnsOwnedAccount[];
  erc8004?: { registry: string; agentId: string; owner?: string; linked: boolean; reason?: string };
  context?: string;
  endpoints: Partial<Record<"web" | "a2a" | "mcp" | "x402", string>>;
  /** CAIP-style `eip155:<chain>:<token>` or `eip155:<chain>:native`. */
  paymentPreference: string[];
  status?: { state?: string; updatedAt?: string; poolUsePct?: number; stopLinePct?: number; pausedUntil?: string };
  checkedAt: string;
  insurer: boolean;
  maySignQuotes?: boolean;
  quoteSignerReason?: string;
}

export interface EnsIdentitiesResponse {
  root: string;
  network: "sepolia";
  chainId: number;
  insurers: string[];
  agents: EnsAgentIdentity[];
}
