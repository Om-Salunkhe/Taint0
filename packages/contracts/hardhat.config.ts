import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import hardhatToolboxMochaEthersPlugin from '@nomicfoundation/hardhat-toolbox-mocha-ethers';
import { configVariable, defineConfig } from 'hardhat/config';

// Optional: a local, gitignored .env (HEDERA_RPC_URL, HEDERA_PRIVATE_KEY) so scripts run without the keystore
// password. Values already in the environment win. Without a .env, the Hardhat keystore is used as before.
const envFile = fileURLToPath(new URL('./.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Hedera's EVM supports Cancun; pin it so the compiler doesn't emit newer opcodes.
const settings = { evmVersion: 'cancun', optimizer: { enabled: true, runs: 200 }, viaIR: true };

export default defineConfig({
  plugins: [hardhatToolboxMochaEthersPlugin],
  solidity: {
    profiles: {
      default: { version: '0.8.39', settings },
      production: { version: '0.8.39', settings },
    },
  },
  networks: {
    // Hedera testnet through the Hashio JSON-RPC relay (chain 296). The key is an ECDSA (secp256k1) account key,
    // read from the environment or the Hardhat keystore: never commit it.
    hederaTestnet: {
      type: 'http',
      chainType: 'l1',
      chainId: 296,
      url: configVariable('HEDERA_RPC_URL'),
      accounts: [configVariable('HEDERA_PRIVATE_KEY')],
    },
  },
});
