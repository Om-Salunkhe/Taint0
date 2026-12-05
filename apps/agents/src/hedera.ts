// Hedera access: one SDK client per agent for writes (topic messages), and the mirror node's REST API for reads
// (topic messages with their payer account, token balances, EVM addresses).

import { AccountId, Client, TopicMessageSubmitTransaction } from '@hiero-ledger/sdk';
import { hederaKey } from './keys.js';

export function agentClient(network: 'testnet' | 'mainnet', accountId: string, key: string): Client {
  const client = network === 'mainnet' ? Client.forMainnet() : Client.forTestnet();
  return client.setOperator(AccountId.fromString(accountId), hederaKey(key));
}

/** Submits one message and waits for consensus. Returns its sequence number and transaction ID. */
export async function submitMessage(client: Client, topicId: string, json: string) {
  const response = await new TopicMessageSubmitTransaction().setTopicId(topicId).setMessage(json).execute(client);
  const receipt = await response.getReceipt(client);
  return { sequence: Number(receipt.topicSequenceNumber ?? 0), transactionId: response.transactionId.toString() };
}

export interface MirrorMessage {
  /** "seconds.nanoseconds", as the mirror node writes it. */
  consensusTimestamp: string;
  sequence: number;
  payer: string;
  contents: string;
}

/** "1733300000.123456789" → Date (millisecond precision). */
export const tsToDate = (ts: string) => new Date(Number(ts.split('.')[0]) * 1000 + Math.floor(Number((ts.split('.')[1] ?? '0').padEnd(9, '0')) / 1e6));
export const dateToTs = (d: Date) => `${Math.floor(d.getTime() / 1000)}.${String((d.getTime() % 1000) * 1_000_000).padStart(9, '0')}`;

export class Mirror {
  constructor(readonly baseUrl: string) {}

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`Mirror node ${res.status} for ${path}`);
    return (await res.json()) as T;
  }

  /** Messages after `afterTs` (exclusive), oldest first, up to `limit`. */
  async topicMessages(topicId: string, afterTs: string, limit = 100): Promise<MirrorMessage[]> {
    const body = await this.get<{
      messages: { consensus_timestamp: string; sequence_number: number; payer_account_id: string; message: string }[];
    }>(`/api/v1/topics/${topicId}/messages?timestamp=gt:${afterTs}&order=asc&limit=${limit}`);
    return body.messages.map((m) => ({
      consensusTimestamp: m.consensus_timestamp,
      sequence: m.sequence_number,
      payer: m.payer_account_id,
      contents: Buffer.from(m.message, 'base64').toString('utf8'),
    }));
  }

  /** Token balance in the token's smallest unit; 0 when the account isn't associated. */
  async tokenBalance(accountId: string, tokenId: string): Promise<bigint> {
    const body = await this.get<{ tokens: { token_id: string; balance: number | string }[] }>(
      `/api/v1/accounts/${accountId}/tokens?token.id=${tokenId}`,
    );
    const t = body.tokens.find((x) => x.token_id === tokenId);
    return t ? BigInt(t.balance) : 0n;
  }

  private evm = new Map<string, string>();

  /** The account's EVM address (its ECDSA alias), cached. */
  async evmAddress(accountId: string): Promise<string> {
    const hit = this.evm.get(accountId);
    if (hit) return hit;
    const body = await this.get<{ evm_address: string }>(`/api/v1/accounts/${accountId}`);
    const addr = body.evm_address.toLowerCase();
    this.evm.set(accountId, addr);
    return addr;
  }
}

/** HashScan link for an account, topic or transaction, for the board and the evidence pack. */
export const hashscan = (network: string, kind: 'account' | 'topic' | 'transaction', id: string) =>
  `https://hashscan.io/${network}/${kind}/${id}`;
