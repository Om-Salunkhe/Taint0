// Helpers shared by the deploy and operations scripts.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

export const MIRROR_URL = process.env.MIRROR_URL ?? 'https://testnet.mirrornode.hedera.com';
/** Circle's USDC on Hedera testnet (token 0.0.429274). */
export const TESTNET_USDC = '0x0000000000000000000000000000000000068cda';

/** Gas can't be estimated for Hedera system-contract calls (HTS, USDC's token facade): send fixed limits. */
export const GAS = {
  deployVerifier: 3_000_000,
  deployPool: 3_000_000,
  deployPolicyManager: 7_000_000,
  deployEscrow: 3_000_000,
  deployBuyerLock: 3_000_000,
  config: 400_000,
  associate: 1_000_000,
  token: 1_000_000,
} as const;

/** The three competing insurers, in deploy order. */
export const INSURER_NAMES = ['sentinel', 'vanguard', 'alpha'] as const;
export type InsurerName = (typeof INSURER_NAMES)[number];

export const DEPLOYMENTS_DIR = new URL('../deployments/', import.meta.url);
/** deployments/hedera-testnet.json for chain 296; deployments/chain-<id>.json for anything else (local dry runs). */
const fileFor = (chainId: number) => new URL(chainId === 296 ? 'hedera-testnet.json' : `chain-${chainId}.json`, DEPLOYMENTS_DIR);
const DEPLOYMENT_FILE = fileFor(296);

/** Minimal ERC-20 ABI for USDC's token facade on Hedera. */
export const ERC20_ABI = [
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
];

export type Deployment = {
  network: string;
  chainId: number;
  deployedAt: string;
  deployer: string;
  usdc: { address: string; tokenId: string; decimals: number };
  contracts: {
    AttestationVerifier: string;
    PolicyManager: string;
    Escrow: string;
    /** Absent in deployments made before the buyer lock. */
    BuyerLock?: string;
    pools: Record<InsurerName, string>;
  };
  roles: {
    owner: string;
    attester: string;
    insurers: Record<InsurerName, { address: string; ens: string; marginBps: number }>;
    recoveryAgent: string | null;
  };
  settings: {
    pools: Record<InsurerName, { maxTotalUsdc: string; maxPerTradeUsdc: string; stopLinePct: number }>;
    maxPaymentWindowSeconds: number;
    lockWindowSeconds: number;
    claimGraceSeconds: number;
    coverDurationSeconds: { min: number; max: number };
    maxLockBps?: number;
    reviewPeriodSeconds?: number;
  };
  eip712: {
    attester: { domain: Record<string, unknown>; note: string };
    quote: { domain: Record<string, unknown>; types: Record<string, { name: string; type: string }[]>; primaryType: 'Quote' };
  };
  abis: Record<string, string>;
};

export function readDeployment(): Deployment {
  try {
    return JSON.parse(readFileSync(DEPLOYMENT_FILE, 'utf8')) as Deployment;
  } catch {
    throw new Error('No deployments/hedera-testnet.json yet. Run `npm run deploy` first.');
  }
}

export function readDeploymentOrNull(): Deployment | null {
  try {
    return readDeployment();
  } catch {
    return null;
  }
}

export function writeDeployment(d: Deployment): string {
  mkdirSync(DEPLOYMENTS_DIR, { recursive: true });
  const file = fileFor(d.chainId);
  writeFileSync(file, JSON.stringify(d, null, 2) + '\n');
  return file.pathname.split('/').slice(-2).join('/');
}

/** Copies a compiled contract's ABI to deployments/abi/<name>.json, for the agents. */
export function exportAbi(name: string): string {
  const artifact = JSON.parse(readFileSync(new URL(`../artifacts/contracts/${name}.sol/${name}.json`, import.meta.url), 'utf8'));
  const dir = new URL('abi/', DEPLOYMENTS_DIR);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL(`${name}.json`, dir), JSON.stringify(artifact.abi, null, 2) + '\n');
  return `deployments/abi/${name}.json`;
}

/** `0.0.N` for a long-zero EVM address such as the USDC token's. */
export const tokenIdOf = (address: string) => `0.0.${BigInt(address)}`;

async function mirror<T>(path: string): Promise<T | undefined> {
  const res = await fetch(`${MIRROR_URL}/api/v1${path}`);
  return res.ok ? ((await res.json()) as T) : undefined;
}

/** The Hedera entity ID (0.0.N) behind an EVM address: a contract or an account. */
export async function entityIdOf(address: string): Promise<string | undefined> {
  const c = await mirror<{ contract_id: string }>(`/contracts/${address}`);
  if (c?.contract_id) return c.contract_id;
  const a = await mirror<{ account: string }>(`/accounts/${address}`);
  return a?.account;
}

/** Whether `address` is associated with `tokenId`, per the mirror node (a few seconds behind consensus). */
export async function isAssociated(address: string, tokenId: string): Promise<boolean | undefined> {
  const entity = await entityIdOf(address);
  if (!entity) return undefined;
  const r = await mirror<{ tokens: unknown[] }>(`/accounts/${entity}/tokens?token.id=${tokenId}`);
  return r ? r.tokens.length > 0 : undefined;
}

/** Polls the mirror node until `address` shows the association, up to ~30 seconds. */
export async function waitForAssociation(address: string, tokenId: string): Promise<boolean> {
  for (let i = 0; i < 10; i++) {
    if (await isAssociated(address, tokenId)) return true;
    await new Promise((r) => setTimeout(r, 3000));
  }
  return false;
}

export const hashscan = (address: string) => `https://hashscan.io/testnet/contract/${address}`;

export function listEnv(name: string): string[] {
  return (process.env[name] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}
