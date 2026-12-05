// One-time Hedera setup from a funded operator account (portal.hedera.com):
//   - one ECDSA account per agent (buyer, seller, sentinel, vanguard, alpha, recovery), with an EVM alias,
//   - each associated with USDC,
//   - the four topics, writable only by the agents (a 1-of-6 submit key),
// and writes the IDs and keys into apps/agents/.env. Existing values in .env are kept, so it is safe to re-run.
//
// Run: bun run setup:testnet   (needs HEDERA_OPERATOR_ID and HEDERA_OPERATOR_KEY in .env)

import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  AccountCreateTransaction,
  AccountId,
  Client,
  Hbar,
  KeyList,
  PrivateKey,
  ReceiptStatusError,
  Status,
  TokenAssociateTransaction,
  TopicCreateTransaction,
} from '@hiero-ledger/sdk';
import { ROLES, TOPICS, type Role } from '../src/config.js';
import { hederaKey } from '../src/keys.js';

const ENV_FILE = fileURLToPath(new URL('../.env', import.meta.url));
const EXAMPLE = fileURLToPath(new URL('../.env.example', import.meta.url));

const e = process.env;
const need = (k: string) => {
  const v = e[k]?.trim();
  if (!v) throw new Error(`${k} is not set in apps/agents/.env (see .env.example)`);
  return v;
};

const network = (e.HEDERA_NETWORK ?? 'testnet') as 'testnet' | 'mainnet';
if (network !== 'testnet' && e.ALLOW_MAINNET_SETUP !== 'true') {
  throw new Error('This script creates accounts and spends HBAR. For mainnet set ALLOW_MAINNET_SETUP=true deliberately.');
}
const usdc = need('USDC_TOKEN_ID');
const operatorId = AccountId.fromString(need('HEDERA_OPERATOR_ID'));
const opText = need('HEDERA_OPERATOR_KEY');
const operatorKey =
  /^(0x)?[0-9a-fA-F]{64}$/.test(opText)
    ? (e.HEDERA_OPERATOR_KEY_TYPE ?? 'ecdsa').toLowerCase() === 'ed25519'
      ? PrivateKey.fromStringED25519(opText.replace(/^0x/, ''))
      : PrivateKey.fromStringECDSA(opText.replace(/^0x/, ''))
    : PrivateKey.fromStringDer(opText);
const client = (network === 'mainnet' ? Client.forMainnet() : Client.forTestnet()).setOperator(operatorId, operatorKey);

/** HBAR each new account starts with (pays its topic messages and contract calls). Override with SETUP_HBAR_<ROLE>. */
const startingHbar = (r: Role) => Number(e[`SETUP_HBAR_${r.toUpperCase()}`] ?? (['sentinel', 'vanguard', 'alpha'].includes(r) ? 10 : 5));

function upsertEnv(updates: Record<string, string>) {
  if (!existsSync(ENV_FILE)) copyFileSync(EXAMPLE, ENV_FILE);
  let text = readFileSync(ENV_FILE, 'utf8');
  for (const [k, v] of Object.entries(updates)) {
    const line = `${k}=${v}`;
    const re = new RegExp(`^${k}=.*$`, 'm');
    text = re.test(text) ? text.replace(re, line) : `${text.trimEnd()}\n${line}\n`;
  }
  writeFileSync(ENV_FILE, text);
}

const accounts = {} as Record<Role, { id: string; key: PrivateKey; created: boolean }>;
for (const r of ROLES) {
  const idVar = `${r.toUpperCase()}_ACCOUNT_ID`;
  const keyVar = `${r.toUpperCase()}_PRIVATE_KEY`;
  if (e[idVar]?.trim() && e[keyVar]?.trim()) {
    accounts[r] = { id: e[idVar]!.trim(), key: hederaKey(e[keyVar]!), created: false };
    continue;
  }
  const key = PrivateKey.generateECDSA();
  const receipt = await (
    await new AccountCreateTransaction()
      .setECDSAKeyWithAlias(key)
      .setInitialBalance(new Hbar(startingHbar(r)))
      .setMaxAutomaticTokenAssociations(10)
      .setAccountMemo(`taintzero ${r} agent`)
      .execute(client)
  ).getReceipt(client);
  const id = receipt.accountId!.toString();
  accounts[r] = { id, key, created: true };
  upsertEnv({ [idVar]: id, [keyVar]: `0x${key.toStringRaw()}` });
  console.log(`created ${r.padEnd(8)} ${id}`);
}

for (const r of ROLES) {
  const a = accounts[r];
  try {
    const tx = await new TokenAssociateTransaction().setAccountId(a.id).setTokenIds([usdc]).freezeWith(client).sign(a.key);
    await (await tx.execute(client)).getReceipt(client);
    console.log(`associated ${r.padEnd(8)} with USDC ${usdc}`);
  } catch (err) {
    if (err instanceof ReceiptStatusError && err.status === Status.TokenAlreadyAssociatedToAccount) continue;
    throw err;
  }
}

// Only the agents can write to the topics: any one agent key signs.
const submitKey = new KeyList(ROLES.map((r) => accounts[r].key.publicKey), 1);
const topicIds: Record<string, string> = {};
for (const t of TOPICS) {
  const v = `TOPIC_${t.toUpperCase()}`;
  if (e[v]?.trim()) {
    topicIds[t] = e[v]!.trim();
    continue;
  }
  const receipt = await (
    await new TopicCreateTransaction().setTopicMemo(`taintzero-${t}`).setSubmitKey(submitKey).setAdminKey(operatorKey.publicKey).execute(client)
  ).getReceipt(client);
  topicIds[t] = receipt.topicId!.toString();
  upsertEnv({ [v]: topicIds[t] });
  console.log(`created topic taintzero-${t} ${topicIds[t]}`);
}

client.close();

console.log('\nAgents (fund their USDC at https://faucet.circle.com, network "Hedera Testnet", using the account ID):');
for (const r of ROLES) {
  console.log(`  ${r.padEnd(8)} ${accounts[r].id.padEnd(12)} EVM ${accounts[r].key.publicKey.toEvmAddress()}  https://hashscan.io/${network}/account/${accounts[r].id}`);
}
console.log('\nTopics:');
for (const t of TOPICS) console.log(`  ${t.padEnd(9)} ${topicIds[t]}  https://hashscan.io/${network}/topic/${topicIds[t]}`);
console.log(`
Next:
  1. USDC: each insurer needs some in its account (its pool until InsurancePool exists); Alpha pays for fraud checks from it.
  2. Claude: run \`ant auth login\` or set ANTHROPIC_API_KEY.
  3. Start apps/evidence (with its Reclaim secret) and apps/demo-bank, then \`bun run start\` here.`);
