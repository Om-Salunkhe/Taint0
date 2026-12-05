// Checks a deployed AttestationVerifier against the running evidence service:
//   1. same signer, domain and types (Attestation, PassAttestation, HoldAttestation),
//   2. optionally, a real statement: set PROOF_ID to a finished pass_sbi (wallet pass) or hold_demo proof's ID and the
//      contract dry-runs it.
// Read-only: it consumes nothing.
import { network } from 'hardhat';
import { TypedDataEncoder } from 'ethers';

const evidenceUrl = process.env.EVIDENCE_URL ?? 'http://localhost:4000';
const address = process.env.VERIFIER_ADDRESS;
if (!address) throw new Error('Set VERIFIER_ADDRESS to the deployed AttestationVerifier.');

type AttesterInfo = {
  signer: string;
  domain: { name: string; version: string; chainId: number; verifyingContract?: string };
  types: Record<string, { name: string; type: string }[]>;
  walletPass: { types: Record<string, { name: string; type: string }[]> };
  hold: { types: Record<string, { name: string; type: string }[]> };
};
type Signed = { statement: Record<string, unknown> & { tradeId: string }; signature: string };

const get = async <T>(path: string): Promise<T> => {
  const res = await fetch(`${evidenceUrl}${path}`);
  if (!res.ok) throw new Error(`GET ${path} returned ${res.status}`);
  return (await res.json()) as T;
};

const { ethers } = await network.create();
const verifier = await ethers.getContractAt('AttestationVerifier', address);
const info = await get<AttesterInfo>('/v1/attester');
const d = await verifier.eip712Domain();

const checks: [string, boolean][] = [
  ['signer', (await verifier.attester()).toLowerCase() === info.signer.toLowerCase()],
  ['domain name', d.name === info.domain.name],
  ['domain version', d.version === info.domain.version],
  ['chain ID', d.chainId === BigInt(info.domain.chainId)],
  ['verifying contract', d.verifyingContract.toLowerCase() === (info.domain.verifyingContract ?? '').toLowerCase()],
  ['type hash', (await verifier.ATTESTATION_TYPEHASH()) === ethers.id(TypedDataEncoder.from(info.types).encodeType('Attestation'))],
  [
    'wallet pass type hash',
    (await verifier.PASS_ATTESTATION_TYPEHASH()) === ethers.id(TypedDataEncoder.from(info.walletPass.types).encodeType('PassAttestation')),
  ],
  [
    'hold type hash',
    (await verifier.HOLD_ATTESTATION_TYPEHASH()) === ethers.id(TypedDataEncoder.from(info.hold.types).encodeType('HoldAttestation')),
  ],
];

const proofId = process.env.PROOF_ID;
if (proofId) {
  const proof = await get<{ check: string; walletPass?: Signed; hold?: Signed }>(`/v1/proofs/${proofId}`);
  if (proof.check === 'pass_sbi') {
    if (!proof.walletPass) throw new Error(`Proof ${proofId} has no wallet pass (start pass_sbi with buyerWallet).`);
    const { statement: s, signature } = proof.walletPass;
    const status = await verifier.checkWalletPass(ethers.id(s.tradeId), String(s.buyerWallet), String(s.sellerWallet), s as never, signature);
    checks.push([`proof ${proofId}: wallet pass dry-run, status ${status}`, status === 0n]);
  } else if (proof.check === 'hold_demo') {
    if (!proof.hold) throw new Error(`Proof ${proofId} has no HoldAttestation (the hold check didn't pass).`);
    const { statement: s, signature } = proof.hold;
    const status = await verifier.checkHold(ethers.id(s.tradeId), s as never, signature);
    checks.push([`proof ${proofId}: hold dry-run, status ${status}`, status === 0n]);
  } else {
    throw new Error(`PROOF_ID must be a pass_sbi or hold_demo proof; ${proofId} is ${proof.check}.`);
  }
}

for (const [name, ok] of checks) console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`);
if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
