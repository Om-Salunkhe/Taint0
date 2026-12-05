// The buyer and seller agents' accounts. Who they are comes from the agents API (`GET /accounts`); balances from the
// mirror node and debt and buyer-lock credit from the contracts. A value that couldn't be read is null with an error,
// never a guess.

export interface ReadValue<T> {
  value: T | null;
  error?: string;
}

export interface AgentAccount {
  /** Hedera account ID. */
  accountId: string;
  link: string;
  evmAddress: string;
  usdcBalance: ReadValue<number>;
}

export interface AgentAccountsResponse {
  buyer: AgentAccount & {
    /** USDC the buyer lock has credited back to the buyer and not yet withdrawn. */
    lockOwedUsdc: ReadValue<number>;
  };
  seller: AgentAccount & {
    /** What the seller still owes from paid claims. PolicyManager refuses new policies while it is above 0. */
    debtUsdc: ReadValue<number>;
    upiConfigured: boolean;
  };
}
