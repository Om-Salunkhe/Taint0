// Encodings from the ENS agent standards, shared by the scripts and the agents' verifier (src/ens.ts).

import { ethers } from 'ethers';

/**
 * ERC-7930 v1 interoperable address for an EVM chain: version 0x0001, chain type 0x0000 (eip155), chain reference
 * (minimal big-endian bytes) with its length, then the 20-byte address with its length. Lowercase hex.
 */
export function erc7930(chainId: number, address: string): string {
  let ref = BigInt(chainId).toString(16);
  if (ref.length % 2) ref = '0' + ref;
  const refLen = (ref.length / 2).toString(16).padStart(2, '0');
  return ('0x00010000' + refLen + ref + '14' + address.toLowerCase().replace(/^0x/, '')).toLowerCase();
}

/** ENSIP-28 Consent typehash, as printed in the spec. */
export const CONSENT_TYPEHASH = '0x8dff32c14409d396587044aa7663b77f60b1d374ec13710f3f0acdc3a810a94d';

export const consentTypes = {
  Consent: [
    { name: 'node', type: 'bytes32' },
    { name: 'accountChainId', type: 'uint256' },
    { name: 'account', type: 'address' },
    { name: 'expiresAt', type: 'uint256' },
  ],
};

/** The ENSIP-28 consent for `account` (on `accountChainId`) being owned by the name `node`. */
export function buildConsent(node: string, accountChainId: number, account: string, expiresAt: bigint) {
  return {
    message: { node, accountChainId, account, expiresAt },
    /** The domain uses the chain the name's records live on (Sepolia here), not the account's chain. */
    domain: (recordsChainId: number) => ({ name: 'ENS Name Owned Accounts', version: '1', chainId: recordsChainId }),
  };
}

/** Recovers the signer of an ENSIP-28 consent (EOA accounts). */
export function recoverConsent(node: string, recordsChainId: number, accountChainId: number, account: string, expiresAt: bigint, signature: string) {
  const c = buildConsent(node, accountChainId, account, expiresAt);
  return ethers.verifyTypedData(c.domain(recordsChainId), consentTypes, c.message, signature);
}
