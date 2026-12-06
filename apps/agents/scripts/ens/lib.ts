// Shared pieces for the ENS scripts: Sepolia ENSv2 addresses and ABIs (from the verified contracts on Sourcify),
// role bitmaps, the team signer and the deployment record in packages/contracts/deployments/ens-sepolia.json.
//
// The team key is the contracts deployer (packages/contracts/.env HEDERA_PRIVATE_KEY) unless ENS_OWNER_KEY is set.
// It owns taintzero.eth; each agent's own key only edits the records the team delegates to it.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ethers } from 'ethers';

export const SEPOLIA_CHAIN_ID = 11155111;
export const RPC_URL = process.env.SEPOLIA_RPC_URL?.trim() || 'https://ethereum-sepolia-rpc.publicnode.com';

/** Sepolia ENSv2 deployment (docs.ens.domains/learn/deployments). */
export const ENS = {
  ethRegistrar: '0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3',
  ethRegistry: '0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4',
  verifiableFactory: '0xda70306c98e97ece36f997a21368e53298572991',
  permissionedResolverImpl: '0x115eb53f0c60696633855f90b138178fb40b2b2c',
  userRegistryImpl: '0x0822d199699f0a9d378617817a1439663234a126',
  universalResolver: '0x24e1d8e068620b647ca097f961a61055f4f42d72',
  mockUsdc: '0x240b0316df57887dbbe58b586508b19e633a14aa',
} as const;

/** ERC-8004 Identity Registry (same address on Sepolia and Hedera testnet). */
export const ERC8004_IDENTITY = '0x8004A818BFB912233c491871b3d84c89A494BD9e';

export const ABI = {
  registrar: [
    'function isAvailable(string label) view returns (bool)',
    'function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)',
    'function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)',
    'function commit(bytes32 commitment)',
    'function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256)',
  ],
  registry: [
    'function getSubregistry(string label) view returns (address)',
    'function getResolver(string label) view returns (address)',
    'function getTokenId(uint256 anyId) view returns (uint256)',
    'function ownerOf(uint256 tokenId) view returns (address)',
    'function roles(uint256 anyId, address account) view returns (uint256)',
    'function hasRoles(uint256 anyId, uint256 roleBitmap, address account) view returns (bool)',
    'function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)',
    'function unregister(uint256 anyId)',
    'function setSubregistry(uint256 anyId, address registry)',
    'function setResolver(uint256 anyId, address resolver)',
    'function setParent(address parent, string label)',
    'function getParent() view returns (address, string)',
    'function grantRootRoles(uint256 roleBitmap, address account) returns (bool)',
  ],
  resolver: [
    'function setText(bytes name, string key, string value)',
    'function setData(bytes name, string key, bytes value)',
    'function setAddress(bytes name, uint256 coinType, bytes addressBytes)',
    'function multicall(bytes[] calls) returns (bytes[])',
    'function grantSetterRoles(bytes setter, address account) returns (bool)',
    'function grantRootRoles(uint256 roleBitmap, address account) returns (bool)',
    'function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)',
    'function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)',
  ],
  userRegistryInit: ['function initialize((address account, uint256 roleBitmap)[] grants)'],
  factory: [
    'function deployProxy(address implementation, uint256 salt, bytes data) returns (address)',
    'event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)',
  ],
  erc20: [
    'function balanceOf(address) view returns (uint256)',
    'function mint(address to, uint256 amount)',
    'function approve(address spender, uint256 amount) returns (bool)',
    'function allowance(address owner, address spender) view returns (uint256)',
  ],
};

const bit = (n: number) => 1n << BigInt(n);
const admin = (r: bigint) => r << 128n;

/** Every role and its admin (one bit per nybble). */
export const ALL_ROLES = BigInt('0x' + '1'.repeat(64));

export const REG = {
  unregister: bit(12),
  renew: bit(16),
  setSubregistry: bit(20),
  setResolver: bit(24),
};
/** Roles the team keeps on every agent subname (and may hand on). */
export const SUBNAME_ROLES =
  REG.unregister | REG.renew | REG.setSubregistry | REG.setResolver |
  admin(REG.unregister) | admin(REG.renew) | admin(REG.setSubregistry) | admin(REG.setResolver);

export const RES = { setAddress: bit(0), setText: bit(4), setData: bit(24) };

// ---- names ----

export const ROOT_LABEL = process.env.ENS_ROOT_LABEL?.trim() || 'taintzero';
export const ROOT_NAME = `${ROOT_LABEL}.eth`;
export const dns = (name: string) => ethers.dnsEncode(name, 255);
export const labelhash = (label: string) => BigInt(ethers.id(label));

// ---- signers ----

export const provider = new ethers.JsonRpcProvider(RPC_URL, SEPOLIA_CHAIN_ID, { staticNetwork: true });

function readEnvValue(file: string, key: string): string | undefined {
  if (!existsSync(file)) return undefined;
  const line = readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
  return line?.slice(key.length + 1).trim().replace(/^["']|["']$/g, '') || undefined;
}

export function teamSigner(): ethers.Wallet {
  const key =
    process.env.ENS_OWNER_KEY?.trim() ||
    readEnvValue(fileURLToPath(new URL('../../../../packages/contracts/.env', import.meta.url)), 'HEDERA_PRIVATE_KEY');
  if (!key) throw new Error('No team key: set ENS_OWNER_KEY or HEDERA_PRIVATE_KEY in packages/contracts/.env');
  return new ethers.Wallet(key, provider);
}

/** Agents that get a name under taintzero.eth, with the env var holding each one's key. */
export const AGENTS = [
  { label: 'sentinel', role: 'insurer', keyVar: 'SENTINEL_PRIVATE_KEY', ownResolver: true },
  { label: 'vanguard', role: 'insurer', keyVar: 'VANGUARD_PRIVATE_KEY', ownResolver: true },
  { label: 'alpha', role: 'insurer', keyVar: 'ALPHA_PRIVATE_KEY', ownResolver: true },
  { label: 'recovery', role: 'recovery', keyVar: 'RECOVERY_PRIVATE_KEY', ownResolver: true },
  { label: 'seller', role: 'seller', keyVar: 'SELLER_PRIVATE_KEY', ownResolver: false },
  { label: 'buyer', role: 'buyer', keyVar: 'BUYER_PRIVATE_KEY', ownResolver: false },
] as const;
export type AgentLabel = (typeof AGENTS)[number]['label'];

export function agentWallet(keyVar: string, p: ethers.Provider = provider): ethers.Wallet {
  const key = process.env[keyVar]?.trim();
  if (!key) throw new Error(`${keyVar} is not set in apps/agents/.env`);
  return new ethers.Wallet(key, p);
}

// ---- deployment record ----

export interface EnsAgentRecord {
  name: string;
  address: string;
  resolver: string;
  tokenId?: string;
  erc8004AgentId?: string;
}
export interface EnsDeployment {
  network: 'sepolia';
  chainId: number;
  root: { name: string; owner: string; resolver?: string; tokenId?: string; expiresAt?: number; subregistry?: string };
  pending?: { secret: string; committedAt: number; resolver: string; duration: number };
  agents: Partial<Record<AgentLabel, EnsAgentRecord>>;
  erc8004?: { chainId: number; registry: string };
  updatedAt: string;
}

export const RECORD_FILE = fileURLToPath(new URL('../../../../packages/contracts/deployments/ens-sepolia.json', import.meta.url));

export function loadRecord(owner: string): EnsDeployment {
  if (existsSync(RECORD_FILE)) return JSON.parse(readFileSync(RECORD_FILE, 'utf8')) as EnsDeployment;
  return { network: 'sepolia', chainId: SEPOLIA_CHAIN_ID, root: { name: ROOT_NAME, owner }, agents: {}, updatedAt: '' };
}

export function saveRecord(r: EnsDeployment) {
  r.updatedAt = new Date().toISOString();
  writeFileSync(RECORD_FILE, JSON.stringify(r, null, 2) + '\n');
}

// ---- helpers ----

/** Deploys a proxy through the VerifiableFactory and returns its address. */
export async function deployProxy(signer: ethers.Wallet, implementation: string, salt: bigint, initData: string) {
  const factory = new ethers.Contract(ENS.verifiableFactory, ABI.factory, signer);
  const tx = await factory.deployProxy(implementation, salt, initData);
  const rc = await tx.wait();
  for (const log of rc!.logs) {
    try {
      const ev = factory.interface.parseLog(log);
      if (ev?.name === 'ProxyDeployed') {
        const addr = ev.args.proxyAddress as string;
        await waitForCode(addr);
        return addr;
      }
    } catch (err) {
      if ((err as Error).message?.startsWith('waitForCode')) throw err;
      // other contracts' logs
    }
  }
  throw new Error(`deployProxy: no ProxyDeployed event in ${tx.hash}`);
}

/**
 * The public RPC is load-balanced: a node that hasn't seen the deploy yet estimates the next call as a plain
 * transfer and it runs out of gas. Wait until the code is visible before using a fresh contract.
 */
export async function waitForCode(addr: string, tries = 30) {
  for (let i = 0; i < tries; i++) {
    if ((await provider.getCode(addr)) !== '0x') {
      await new Promise((r) => setTimeout(r, 3000));
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`waitForCode: no code at ${addr}`);
}

/** Salt for an owned PermissionedResolver: keccak256(abi.encode(keccak256("OwnedResolver"), owner, version)). */
export function resolverSalt(owner: string, version: number) {
  const coder = ethers.AbiCoder.defaultAbiCoder();
  return BigInt(ethers.keccak256(coder.encode(['bytes32', 'address', 'uint256'], [ethers.id('OwnedResolver'), owner, version])));
}

export async function deployResolver(signer: ethers.Wallet, version: number) {
  const init = new ethers.Interface(ABI.resolver).encodeFunctionData('initialize', [[{ account: signer.address, roleBitmap: ALL_ROLES }], []]);
  return deployProxy(signer, ENS.permissionedResolverImpl, resolverSalt(signer.address, version), init);
}

export const fmtEth = (v: bigint) => ethers.formatEther(v);

export async function step<T>(label: string, fn: () => Promise<T>): Promise<T> {
  process.stdout.write(`- ${label} ... `);
  const out = await fn();
  console.log('done');
  return out;
}
