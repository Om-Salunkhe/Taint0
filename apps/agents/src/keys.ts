// Agent keys. Every agent account uses an ECDSA (secp256k1) key so the same key signs Hedera transactions, EIP-712
// quotes and EVM contract calls. Keys come from .env as raw hex (0x… or bare) or DER.

import { PrivateKey } from '@hiero-ledger/sdk';
import { Wallet } from 'ethers';

export function hederaKey(text: string): PrivateKey {
  const t = text.trim();
  const key = /^(0x)?[0-9a-fA-F]{64}$/.test(t) ? PrivateKey.fromStringECDSA(t.replace(/^0x/, '')) : PrivateKey.fromStringDer(t);
  if (!/secp256k1|ecdsa/i.test(key.type)) throw new Error(`Agent keys must be ECDSA (secp256k1); got ${key.type}`);
  return key;
}

/** The same key as an ethers wallet (for EIP-712 quotes and contract calls). */
export const evmWallet = (text: string) => new Wallet(`0x${hederaKey(text).toStringRaw()}`);

/** Raw hex without 0x, the form x402's Hedera signer and `.env` use. */
export const rawHex = (text: string) => hederaKey(text).toStringRaw();
