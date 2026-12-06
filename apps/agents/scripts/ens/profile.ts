// What each agent publishes about itself (ENS agent-context, ERC-8004 registration file), generated from
// config/agents.json and the Hedera deployment record. Nothing here is typed by hand: change the config, re-run.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ERC8004_IDENTITY, ROOT_NAME, type AgentLabel } from './lib.js';

const cfg = JSON.parse(readFileSync(fileURLToPath(new URL('../../config/agents.json', import.meta.url)), 'utf8'));
const hedera = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../packages/contracts/deployments/hedera-testnet.json', import.meta.url)), 'utf8'));

export const HEDERA_CHAIN_ID = 296;
export const ERC8004_REGISTRY_ID = `eip155:${HEDERA_CHAIN_ID}:${ERC8004_IDENTITY}`;

/** Public URLs, set once the web app and agents are deployed. Without them no web / A2A endpoint is published. */
export const PUBLIC = {
  web: process.env.PUBLIC_WEB_URL?.trim().replace(/\/$/, ''),
  agentsApi: process.env.PUBLIC_AGENTS_URL?.trim().replace(/\/$/, ''),
  fraud: process.env.PUBLIC_FRAUD_URL?.trim().replace(/\/$/, ''),
};

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const pct = (bps: number) => `${(bps / 100).toFixed(2)}%`;

const INSURERS = ['sentinel', 'vanguard', 'alpha'] as const;
const isInsurer = (l: AgentLabel): l is (typeof INSURERS)[number] => (INSURERS as readonly string[]).includes(l);

export function displayName(label: AgentLabel): string {
  if (isInsurer(label)) return cfg.insurers[label].name as string;
  return label[0]!.toUpperCase() + label.slice(1);
}

export function description(label: AgentLabel): string {
  if (isInsurer(label)) {
    const p = cfg.insurers[label];
    return `${p.name}, a ${p.style} insurer agent in Taint Zero: prices and backs freeze-risk cover for P2P USDC-for-rupee trades on Hedera.`;
  }
  return {
    recovery: 'Taint Zero recovery agent: writes the bank letter, rechecks a hold, proposes a write-off when a freeze is final.',
    seller: "Taint Zero seller's agent: collects signed insurer quotes, buys the cheapest cover that fills the trade, locks the USDC in escrow.",
    buyer: "Taint Zero buyer's agent: starts the buyer's private bank proof and the UPI payment proof; never reveals the account.",
  }[label];
}

/** ENSIP-26 agent-context: what the agent does, its terms and how to check its quotes (Markdown). */
export function agentContext(label: AgentLabel): string {
  const name = `${label}.${ROOT_NAME}`;
  const lines = [`# ${displayName(label)} (${name})`, '', description(label), ''];
  if (isInsurer(label)) {
    const p = cfg.insurers[label];
    const pool = hedera.contracts.pools[label] as string;
    const tiers = Object.entries(p.tiersByGroup as Record<string, number[]>).map(([g, t]) => `${g}: ${t.join('/')}%`).join(', ');
    const fraud = p.fraudCheck === 'sell' ? `sells a fraud check over x402 (${p.fraudCheckPriceUsd})`
      : p.fraudCheck === 'buy' ? `buys the fraud check over x402 (cap $${p.fraudCheckDailyCapUsd}/day)` : 'no fraud check';
    lines.push(
      '## Terms',
      `- Risk groups: ${(p.groups as string[]).join(', ')}; cover levels ${tiers}`,
      `- Fee: formula price within ±${p.bandPct}% band, margin ${pct(p.marginBps)}; fee cap 10%`,
      `- Per-trade limit ${inr(p.perTradeLimitInr)}; team approval above ${inr(p.approvalAboveInr)}; stops at ${p.stopLinePct}% pool use`,
      `- ${fraud}`,
      '',
      '## Verify a quote',
      `- Pool: InsurancePool ${pool} on Hedera testnet (eip155:${HEDERA_CHAIN_ID})`,
      `- Quotes are EIP-712 "${hedera.eip712.quote.domain.name}" v${hedera.eip712.quote.domain.version}, verifyingContract ${hedera.contracts.PolicyManager}`,
      `- The signer must be a verified owned account of ${name} on chain ${HEDERA_CHAIN_ID} (ENSIP-28 \`accounts[${HEDERA_CHAIN_ID}]\`)`,
      `- Registered in ERC-8004 (${ERC8004_REGISTRY_ID}); see \`agent-registration[...]\` (ENSIP-25)`,
      '- Live state: text record `taintzero.status`, written by the agent itself',
    );
  } else {
    lines.push(`- Acts on Hedera testnet (eip155:${HEDERA_CHAIN_ID}) with the account in \`accounts[${HEDERA_CHAIN_ID}]\``);
  }
  return lines.join('\n');
}

/** ERC-8004 registration file (registration-v1). */
export function registrationFile(label: AgentLabel, agentId: bigint | number) {
  const name = `${label}.${ROOT_NAME}`;
  const services: { name: string; endpoint: string; version?: string }[] = [{ name: 'ENS', endpoint: name, version: 'v1' }];
  if (PUBLIC.web) services.push({ name: 'web', endpoint: isInsurer(label) ? `${PUBLIC.web}/agents/info?agent=${label}` : PUBLIC.web });
  if (PUBLIC.agentsApi) services.push({ name: 'A2A', endpoint: `${PUBLIC.agentsApi}/agents` });
  return {
    type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
    name: `${displayName(label)} (${name})`,
    description: description(label),
    image: '',
    services,
    x402Support: isInsurer(label) && cfg.insurers[label].fraudCheck !== 'none',
    active: true,
    registrations: [{ agentId: Number(agentId), agentRegistry: ERC8004_REGISTRY_ID }],
    supportedTrust: isInsurer(label) ? ['crypto-economic'] : [],
  };
}

export const dataUri = (obj: unknown) => `data:application/json;base64,${Buffer.from(JSON.stringify(obj)).toString('base64')}`;
