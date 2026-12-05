// An agent's step list for one trade: wake → checks → tool calls → decision → quote. The full list is kept in the
// store and served to the Agent Arena; its keccak256 hash rides on the topic message so anyone can check it later.

import { keccak256, toUtf8Bytes } from 'ethers';

export interface Step {
  at: string;
  step: string;
  detail?: unknown;
}

export class Trace {
  readonly steps: Step[] = [];

  constructor(
    readonly agent: string,
    readonly tradeId: string,
    private readonly log: (line: string) => void = () => {},
  ) {}

  add(step: string, detail?: unknown) {
    this.steps.push({ at: new Date().toISOString(), step, ...(detail === undefined ? {} : { detail }) });
    this.log(`[${this.agent}] ${this.tradeId} ${step}${detail === undefined ? '' : ` ${short(detail)}`}`);
  }

  /** Steps as plain JSON (bigints as strings), the form that is stored and hashed. */
  json(): Step[] {
    return JSON.parse(stringify(this.steps));
  }

  hash(): string {
    return keccak256(toUtf8Bytes(stringify(this.steps)));
  }
}

const stringify = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x));

const short = (v: unknown) => {
  const s = typeof v === 'string' ? v : stringify(v);
  return s.length > 300 ? `${s.slice(0, 300)}…` : s;
};
