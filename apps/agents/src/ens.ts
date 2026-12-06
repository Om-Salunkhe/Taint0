// ENS agent identity (Sepolia ENSv2). Every Taint Zero agent is a name under ENS_ROOT (taintzero.eth). This module
// reads those names through the ENSv2 Universal Resolver and verifies, from public data alone:
//   - ENSIP-28 owned accounts: each listed Hedera account carries the account's own EIP-712 consent;
//   - ENSIP-25 + ERC-8004: the name's agent-registration record and the registry entry on Hedera point at each
//     other, and the registry entry is owned by a verified owned account;
//   - ENSIP-26 / ENSIP-31 / status: what the agent does, how it wants to be paid, whether it is open.
// The seller's agent uses `verifySigner` before it accepts a quote; the API serves `identity` to the web app.

import { ethers } from 'ethers';
import { erc7930, recoverConsent } from './ens-standards.js';

export const SEPOLIA_CHAIN_ID = 11155111;
export const HEDERA_CHAIN_ID = 296;
/** ENSv2 Universal Resolver on Sepolia (docs.ens.domains/learn/deployments). */
export const UNIVERSAL_RESOLVER = '0x24e1d8e068620b647ca097f961a61055f4f42d72';

const UR_ABI = ['function resolve(bytes name, bytes data) view returns (bytes, address)'];
const RESOLVER = new ethers.Interface([
  'function text(bytes32 node, string key) view returns (string)',
  'function data(bytes32 node, string key) view returns (bytes)',
  'function addr(bytes32 node, uint256 coinType) view returns (bytes)',
]);
const ERC8004_ABI = [
  'function tokenURI(uint256 agentId) view returns (string)',
  'function ownerOf(uint256 agentId) view returns (address)',
];
const coder = ethers.AbiCoder.defaultAbiCoder();

export interface OwnedAccount {
  chainId: number;
  address: string;
  verified: boolean;
  expiresAt?: number;
  reason?: string;
}

export interface AgentIdentity {
  name: string;
  /** False when the name has no resolver or records (pruned, or never created). */
  resolves: boolean;
  /** Address record for Hedera (ENSIP-11 coin type 0x80000000 | 296). */
  hederaAddress?: string;
  ownedAccounts: OwnedAccount[];
  erc8004?: { registry: string; agentId: string; owner?: string; linked: boolean; reason?: string };
  context?: string;
  endpoints: Partial<Record<'web' | 'a2a' | 'mcp' | 'x402', string>>;
  /** ENSIP-31 payment preference, parsed to CAIP-style `eip155:<chain>:<token or native>` entries. */
  paymentPreference: string[];
  status?: { state?: string; updatedAt?: string; [k: string]: unknown };
  checkedAt: string;
}

export interface EnsOptions {
  root: string;
  rpcUrl: string;
  hederaRpcUrl: string;
  /** Cache lifetime for an identity, so a burst of quotes costs one lookup. */
  ttlMs?: number;
}

export class EnsDirectory {
  private readonly sepolia: ethers.JsonRpcProvider;
  private readonly hedera: ethers.JsonRpcProvider;
  private readonly ur: ethers.Contract;
  private readonly cache = new Map<string, { at: number; value: AgentIdentity }>();
  readonly root: string;

  constructor(private readonly o: EnsOptions) {
    this.root = o.root;
    this.sepolia = new ethers.JsonRpcProvider(o.rpcUrl, SEPOLIA_CHAIN_ID, { staticNetwork: true });
    this.hedera = new ethers.JsonRpcProvider(o.hederaRpcUrl, HEDERA_CHAIN_ID, { staticNetwork: true });
    this.ur = new ethers.Contract(UNIVERSAL_RESOLVER, UR_ABI, this.sepolia);
  }

  /** Calls one resolver function through the Universal Resolver. A missing name or record is `undefined`. */
  private async call(name: string, fn: 'text' | 'data' | 'addr', arg: string | bigint): Promise<string | undefined> {
    const node = ethers.namehash(name);
    try {
      const [out] = (await this.ur.resolve(ethers.dnsEncode(name, 255), RESOLVER.encodeFunctionData(fn, [node, arg]))) as [string, string];
      const [value] = RESOLVER.decodeFunctionResult(fn, out);
      return value === '' || value === '0x' ? undefined : (value as string);
    } catch {
      return undefined;
    }
  }

  text(name: string, key: string) {
    return this.call(name, 'text', key);
  }
  data(name: string, key: string) {
    return this.call(name, 'data', key);
  }
  async addr(name: string, chainId: number) {
    const raw = await this.call(name, 'addr', 0x80000000n | BigInt(chainId));
    return raw && ethers.dataLength(raw) === 20 ? ethers.getAddress(raw) : undefined;
  }

  /** The insurers currently in the market: the root's `taintzero.insurers` list, each a name that still resolves. */
  async insurers(): Promise<string[]> {
    const list = (await this.text(this.root, 'taintzero.insurers'))?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
    const names = list.map((l) => `${l}.${this.root}`);
    const alive = await Promise.all(names.map(async (n) => ((await this.addr(n, HEDERA_CHAIN_ID)) ? n : undefined)));
    return alive.filter((n): n is string => !!n);
  }

  /** ENSIP-28: the accounts the name lists on `chainId`, each checked against its own signed consent. */
  async ownedAccounts(name: string, chainId = HEDERA_CHAIN_ID): Promise<OwnedAccount[]> {
    const list = await this.data(name, `accounts[${chainId}]`);
    if (!list) return [];
    const words = (ethers.dataLength(list) / 32) | 0;
    const node = ethers.namehash(name);
    const now = Math.floor(Date.now() / 1000);
    const out: OwnedAccount[] = [];
    for (let i = 0; i < words; i++) {
      const address = ethers.getAddress(ethers.dataSlice(list, i * 32 + 12, i * 32 + 32));
      const proof = await this.data(name, `accounts[${chainId}][${address.toLowerCase()}]`);
      if (!proof) {
        out.push({ chainId, address, verified: false, reason: 'no consent record' });
        continue;
      }
      try {
        const [expiresAtBig, signature] = coder.decode(['uint256', 'bytes'], proof) as unknown as [bigint, string];
        const expiresAt = Number(expiresAtBig);
        let reason: string | undefined;
        if (!expiresAt || ethers.dataLength(signature) === 0) reason = 'empty consent';
        else if (now >= expiresAt) reason = 'consent expired';
        else if (expiresAt > now + 2 * 366 * 86400) reason = 'consent too far in the future';
        else if (recoverConsent(node, SEPOLIA_CHAIN_ID, chainId, address, expiresAtBig, signature).toLowerCase() !== address.toLowerCase()) {
          reason = 'consent not signed by the account';
        }
        out.push({ chainId, address, verified: !reason, expiresAt, ...(reason && { reason }) });
      } catch {
        out.push({ chainId, address, verified: false, reason: 'malformed consent' });
      }
    }
    return out;
  }

  /** ENSIP-25 both ways: the registry entry names this ENS name, and the name carries the agent-registration record. */
  async erc8004(name: string, owned: OwnedAccount[]): Promise<AgentIdentity['erc8004']> {
    const ref = await this.text(name, 'taintzero.erc8004');
    const m = ref?.match(/^eip155:(\d+):(0x[0-9a-fA-F]{40}):(\d+)$/);
    if (!m) return undefined;
    const [, chain, registry, agentId] = m as unknown as [string, string, string, string];
    const base = { registry: `eip155:${chain}:${registry}`, agentId };
    if (Number(chain) !== HEDERA_CHAIN_ID) return { ...base, linked: false, reason: 'registry is not on Hedera testnet' };
    const record = await this.text(name, `agent-registration[${erc7930(HEDERA_CHAIN_ID, registry)}][${agentId}]`);
    if (!record) return { ...base, linked: false, reason: 'no ENSIP-25 agent-registration record' };
    try {
      const reg = new ethers.Contract(registry, ERC8004_ABI, this.hedera);
      const [owner, uri] = (await Promise.all([reg.ownerOf(agentId), reg.tokenURI(agentId)])) as [string, string];
      const file = parseDataUri(uri) as { services?: { name: string; endpoint: string }[]; registrations?: { agentId: number; agentRegistry: string }[] } | undefined;
      const namesUs = file?.services?.some((s) => s.name === 'ENS' && s.endpoint.toLowerCase() === name.toLowerCase());
      const listsId = file?.registrations?.some((r) => String(r.agentId) === agentId && r.agentRegistry.toLowerCase() === base.registry.toLowerCase());
      const ownerOk = owned.some((a) => a.verified && a.address.toLowerCase() === owner.toLowerCase());
      const reason = !namesUs ? 'registry entry does not name this ENS name' : !listsId ? 'registration file lists another agent' : !ownerOk ? 'registry entry not owned by a verified account' : undefined;
      return { ...base, owner: ethers.getAddress(owner), linked: !reason, ...(reason && { reason }) };
    } catch (err) {
      return { ...base, linked: false, reason: `registry unreadable: ${(err as Error).message.slice(0, 80)}` };
    }
  }

  /** Everything a name says about its agent, verified. Cached for `ttlMs` (default 60 s). */
  async identity(name: string, fresh = false): Promise<AgentIdentity> {
    const hit = this.cache.get(name);
    if (!fresh && hit && Date.now() - hit.at < (this.o.ttlMs ?? 60_000)) return hit.value;
    const [hederaAddress, context, statusRaw, payRaw, web, a2a, mcp, x402] = await Promise.all([
      this.addr(name, HEDERA_CHAIN_ID),
      this.text(name, 'agent-context'),
      this.text(name, 'taintzero.status'),
      this.data(name, 'payment-preference'),
      this.text(name, 'agent-endpoint[web]'),
      this.text(name, 'agent-endpoint[a2a]'),
      this.text(name, 'agent-endpoint[mcp]'),
      this.text(name, 'agent-endpoint[x402]'),
    ]);
    const ownedAccounts = hederaAddress ? await this.ownedAccounts(name) : [];
    const value: AgentIdentity = {
      name,
      resolves: !!hederaAddress,
      ...(hederaAddress && { hederaAddress }),
      ownedAccounts,
      erc8004: hederaAddress ? await this.erc8004(name, ownedAccounts) : undefined,
      ...(context && { context }),
      endpoints: { ...(web && { web }), ...(a2a && { a2a }), ...(mcp && { mcp }), ...(x402 && { x402 }) },
      paymentPreference: payRaw ? parsePaymentPreference(payRaw) : [],
      ...(statusRaw && { status: safeJson(statusRaw) }),
      checkedAt: new Date().toISOString(),
    };
    this.cache.set(name, { at: Date.now(), value });
    return value;
  }

  /**
   * Why `signer` may NOT sign quotes for `name`, or undefined when it may: the name must be a live insurer under the
   * root, the signer a verified owned account on Hedera, the ERC-8004 link intact, and the agent not paused.
   */
  async verifySigner(name: string, signer: string): Promise<string | undefined> {
    if (!name.toLowerCase().endsWith(`.${this.root.toLowerCase()}`)) return `not a ${this.root} agent`;
    const live = await this.insurers();
    if (!live.some((n) => n.toLowerCase() === name.toLowerCase())) return `${name} is not in ${this.root}'s insurer list`;
    const id = await this.identity(name);
    if (!id.resolves) return `${name} does not resolve`;
    const acct = id.ownedAccounts.find((a) => a.address.toLowerCase() === signer.toLowerCase());
    if (!acct) return `${signer} is not an owned account of ${name}`;
    if (!acct.verified) return `owned account not verified: ${acct.reason}`;
    if (!id.erc8004?.linked) return `ERC-8004 link failed: ${id.erc8004?.reason ?? 'no registry reference'}`;
    if (id.status?.state === 'paused') return `${name} is paused`;
    return undefined;
  }

  /**
   * Writes `taintzero.status` on the agent's own name with the agent's own key (the team delegated exactly this key
   * to it through Enhanced Access Control). Needs a little Sepolia ETH on the agent's address.
   */
  async writeStatus(name: string, privateKey: string, status: Record<string, unknown>) {
    const signer = new ethers.Wallet(privateKey, this.sepolia);
    const dn = ethers.dnsEncode(name, 255);
    const ur = new ethers.Contract(UNIVERSAL_RESOLVER, ['function findResolver(bytes name) view returns (address, bytes32, uint256)'], this.sepolia);
    const [resolver] = (await ur.findResolver(dn)) as [string];
    if (resolver === ethers.ZeroAddress) throw new Error(`${name} has no resolver`);
    const res = new ethers.Contract(resolver, ['function setText(bytes name, string key, string value)'], signer);
    const tx = await res.setText(dn, 'taintzero.status', JSON.stringify({ ...status, updatedAt: new Date().toISOString() }));
    await tx.wait();
    this.cache.delete(name);
    return tx.hash as string;
  }

  forget(name?: string) {
    if (name) this.cache.delete(name);
    else this.cache.clear();
  }
}

function safeJson(s: string): AgentIdentity['status'] {
  try {
    const v = JSON.parse(s);
    return v && typeof v === 'object' ? v : { state: String(v) };
  } catch {
    return { state: s };
  }
}

export function parseDataUri(uri: string): unknown {
  const m = uri.match(/^data:application\/json;base64,(.+)$/);
  if (!m) return undefined;
  try {
    return JSON.parse(Buffer.from(m[1]!, 'base64').toString('utf8'));
  } catch {
    return undefined;
  }
}

/** ENSIP-31: concatenated ERC-7930 v1 entries (EVM only here). A malformed record yields no entries. */
export function parsePaymentPreference(hex: string): string[] {
  const b = ethers.getBytes(hex);
  const out: string[] = [];
  let i = 0;
  while (i < b.length) {
    if (i + 5 > b.length || b[i] !== 0x00 || b[i + 1] !== 0x01) return [];
    const chainType = (b[i + 2]! << 8) | b[i + 3]!;
    const refLen = b[i + 4]!;
    const ref = b.slice(i + 5, i + 5 + refLen);
    const addrLenAt = i + 5 + refLen;
    if (addrLenAt >= b.length) return [];
    const addrLen = b[addrLenAt]!;
    const addr = b.slice(addrLenAt + 1, addrLenAt + 1 + addrLen);
    if (addr.length !== addrLen || chainType !== 0) return [];
    const chain = BigInt(ethers.hexlify(ref)).toString();
    out.push(addrLen === 0 ? `eip155:${chain}:native` : `eip155:${chain}:${ethers.getAddress(ethers.hexlify(addr))}`);
    i = addrLenAt + 1 + addrLen;
  }
  return out;
}
