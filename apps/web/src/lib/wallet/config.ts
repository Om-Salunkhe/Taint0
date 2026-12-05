import { cookieStorage, createStorage } from "wagmi";
import { WagmiAdapter } from "@reown/appkit-adapter-wagmi";
import { hederaTestnet, type AppKitNetwork } from "@reown/appkit/networks";
import { env } from "@/env";

/** Hedera's EVM relay (chain 296). Every trade, escrow and pool action settles here. */
export const WALLET_NETWORKS: [AppKitNetwork, ...AppKitNetwork[]] = [
  hederaTestnet,
];

export const walletProjectId = env.NEXT_PUBLIC_PROJECT_ID;

export const wagmiAdapter = new WagmiAdapter({
  networks: WALLET_NETWORKS,
  projectId: walletProjectId,
  ssr: true,
  storage: createStorage({ storage: cookieStorage }),
});
