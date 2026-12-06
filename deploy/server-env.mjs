#!/usr/bin/env node
// Makes the server env files from the deployment env files in the repo root, on your own machine.
//   node deploy/server-env.mjs <public-ip> <web-url> [domain]
//   node deploy/server-env.mjs 34.93.10.20 https://taintzero.vercel.app
// Reads   apps/<app>/.env.production for agents, evidence, demo-bank and web   (gitignored, never committed)
// Writes  .env.server.agents .env.server.evidence .env.server.demo-bank .env.server.web   (gitignored)
// It never prints a value.
import { readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { resolve } from 'node:path';

const [ip, webUrl, domainArg] = process.argv.slice(2);
if (!ip || !webUrl) {
  console.error('usage: node deploy/server-env.mjs <public-ip> <web-url> [domain]');
  process.exit(1);
}
const domain = domainArg || `${ip.replaceAll('.', '-')}.sslip.io`;
const url = (sub) => `https://${sub}.${domain}`;
const root = resolve(import.meta.dirname, '..');

function convert(name, set, drop = []) {
  const src = resolve(root, 'apps', name, '.env.production');
  if (!existsSync(src)) throw new Error(`missing ${src}`);
  const out = [];
  const seen = new Set();
  for (const line of readFileSync(src, 'utf8').split('\n')) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=/);
    if (!m) { out.push(line.startsWith('# Render') || line.startsWith('# Vercel') ? `# Server deploy (${name}). Secrets: never commit this file.` : line); continue; }
    const key = m[1];
    if (drop.includes(key)) continue;
    seen.add(key);
    out.push(key in set ? `${key}=${set[key]}` : line);
  }
  for (const [k, v] of Object.entries(set)) if (!seen.has(k)) out.push(`${k}=${v}`);
  const dest = resolve(root, `.env.server.${name}`);
  writeFileSync(dest, out.join('\n').replace(/\n*$/, '\n'));
  chmodSync(dest, 0o600);
  console.log(`wrote .env.server.${name}`);
}

convert('agents', {
  API_HOST: '127.0.0.1', API_PORT: '4200', EVIDENCE_URL: url('evidence'),
  FRAUD_CHECK_URL: 'http://localhost:4300', FRAUD_PORT: '4300', AGENTS_DATA_FILE: '/var/data/agents.sqlite',
}, ['PORT', 'NODE_VERSION']);
convert('evidence', {
  PORT: '4000', CORS_ORIGINS: webUrl.replace(/\/+$/, ''), DEMO_BANK_URL: url('bank'),
  EVIDENCE_DATA_FILE: '/var/data/evidence.json',
}, ['NODE_VERSION']);
convert('demo-bank', {
  PORT: '4100', HOST: '127.0.0.1', COOKIE_SECURE: 'true', DEMO_BANK_DATA_FILE: '/var/data/demo-bank.json',
}, ['NODE_VERSION']);
convert('web', { AGENTS_API_URL: url('agents') });

console.log(`
Addresses:
  agents    ${url('agents')}
  evidence  ${url('evidence')}
  bank      ${url('bank')}
Reclaim callback: ${url('evidence')}/reclaim/callback`);
