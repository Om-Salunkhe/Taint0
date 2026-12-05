// Each insurer's pool, read live. With an InsurancePool address set: `getPoolMetrics()` on the contract. Without one
// (contracts not deployed yet): the insurer account's USDC balance from the mirror node, and the cover it has
// promised from its own policy record. Real numbers either way.

import type { Chain } from './chain.js';
import type { Config, InsurerKey } from './config.js';
import type { Mirror } from './hedera.js';
import { utilization } from './pricing.js';
import type { Store } from './store.js';

export interface PoolView {
  balanceMicro: bigint;
  reservedMicro: bigint;
  /** Share of the pool promised, 0–1. */
  utilization: number;
  source: 'contract' | 'account';
  /** The pool contract address, or the insurer's account ID. */
  poolId: string;
}

export class Pools {
  constructor(
    private readonly cfg: Config,
    private readonly mirror: Mirror,
    private readonly store: Store,
    private readonly chain: Chain,
  ) {}

  async view(agent: InsurerKey): Promise<PoolView> {
    const contract = this.cfg.contracts.pools[agent];
    if (contract) {
      const m = await this.chain.poolMetrics(contract);
      return { balanceMicro: m.balance, reservedMicro: m.reserved, utilization: utilization(m.balance, m.reserved), source: 'contract', poolId: contract };
    }
    const account = this.cfg.accounts[agent].id;
    const balance = await this.mirror.tokenBalance(account, this.cfg.usdcTokenId);
    const reserved = this.store.reservedMicro(agent);
    return { balanceMicro: balance, reservedMicro: reserved, utilization: utilization(balance, reserved), source: 'account', poolId: account };
  }
}
