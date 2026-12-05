// ENS agent-standard encodings against the spec examples (ENSIP-25, -28, -31). Offline.
import assert from 'node:assert/strict';
import { ethers } from 'ethers';
import { parseDataUri, parsePaymentPreference } from '../src/ens.js';
import { CONSENT_TYPEHASH, buildConsent, consentTypes, erc7930, recoverConsent } from '../src/ens-standards.js';

// ENSIP-25 example: ERC-8004 on mainnet as an ERC-7930 address.
assert.equal(erc7930(1, '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432'), '0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432');
// Hedera testnet (chain 296 = 0x0128) takes a 2-byte chain reference.
assert.equal(erc7930(296, '0x8004A818BFB912233c491871b3d84c89A494BD9e'), '0x00010000020128148004a818bfb912233c491871b3d84c89a494bd9e');

// ENSIP-31 example: USDC on Ethereum, USDC on Base, native ETH on Ethereum.
const pref = '0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb480001000002210514833589fcd6edb6e08f4c7c32d4f71b54bda0291300010000010100';
assert.deepEqual(parsePaymentPreference(pref), [
  'eip155:1:0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  'eip155:8453:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  'eip155:1:native',
]);
assert.deepEqual(parsePaymentPreference(pref.slice(0, -2)), [], 'a malformed record is ignored whole');
assert.deepEqual(parsePaymentPreference(erc7930(296, '0x0000000000000000000000000000000000068cDa')), ['eip155:296:0x0000000000000000000000000000000000068cDa']);

// ENSIP-28: the Consent typehash as printed in the spec, and a consent that round-trips.
assert.equal(ethers.id('Consent(bytes32 node,uint256 accountChainId,address account,uint256 expiresAt)'), CONSENT_TYPEHASH);
const domainSep = ethers.TypedDataEncoder.hashDomain(buildConsent(ethers.ZeroHash, 1, ethers.ZeroAddress, 1n).domain(11155111));
assert.equal(domainSep, '0x0e8de794261382cbb6e04b05bebc36d7e32e3461ee7f992d81fb7236a1419cd6', 'Sepolia domain separator from the spec');
const w = ethers.Wallet.createRandom();
const node = ethers.namehash('sentinel.taintzero.eth');
const c = buildConsent(node, 296, w.address, 1_900_000_000n);
const sig = await w.signTypedData(c.domain(11155111), consentTypes, c.message);
assert.equal(recoverConsent(node, 11155111, 296, w.address, 1_900_000_000n, sig), w.address);
assert.notEqual(recoverConsent(ethers.namehash('alpha.taintzero.eth'), 11155111, 296, w.address, 1_900_000_000n, sig), w.address, 'bound to the name');
assert.notEqual(recoverConsent(node, 1, 296, w.address, 1_900_000_000n, sig), w.address, 'bound to the records chain');

// ERC-8004 registration files are data: URIs.
assert.deepEqual(parseDataUri(`data:application/json;base64,${Buffer.from('{"a":1}').toString('base64')}`), { a: 1 });
assert.equal(parseDataUri('https://example.com/x.json'), undefined);

console.log('ens: encodings match the ENSIP examples');
