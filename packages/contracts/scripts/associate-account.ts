// Associates an account with USDC, so it can receive USDC. Every wallet that receives USDC needs this once: the
// treasury, the 3 insurers, the recovery agent, buyers and sellers.
//   npm run associate                                → the deployer (HEDERA_PRIVATE_KEY)
//   $env:ACCOUNT_PRIVATE_KEY="0x…"; npm run associate → any other ECDSA account (an agent's wallet)
// Uses the token's HIP-719 facade (`associate()` on the token address), which an ordinary account can call.
import { network } from 'hardhat';
import { Wallet } from 'ethers';
import { GAS, TESTNET_USDC, isAssociated, readDeploymentOrNull, tokenIdOf, waitForAssociation } from './lib.js';

const usdcAddress = readDeploymentOrNull()?.usdc.address ?? process.env.USDC_ADDRESS ?? TESTNET_USDC;
const tokenId = tokenIdOf(usdcAddress);

const { ethers } = await network.create();
const account = process.env.ACCOUNT_PRIVATE_KEY
  ? new Wallet(process.env.ACCOUNT_PRIVATE_KEY, ethers.provider)
  : (await ethers.getSigners())[0];
console.log(`Account ${account.address}, USDC ${tokenId}`);

if (await isAssociated(account.address, tokenId)) {
  console.log('Already associated. Nothing to do.');
} else {
  const token = new ethers.Contract(usdcAddress, ['function associate() returns (uint256)'], account);
  await (await token.associate({ gasLimit: GAS.associate })).wait();
  console.log((await waitForAssociation(account.address, tokenId)) ? 'Associated.' : 'Sent. The mirror node does not show it yet; check again in a minute.');
}
