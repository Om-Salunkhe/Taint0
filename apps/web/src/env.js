import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  /**
   * Specify your server-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars.
   */
  server: {
    NODE_ENV: z.enum(["development", "test", "production"]),
    /** The agents HTTP API (apps/agents). Called only from route handlers, never from the browser. */
    AGENTS_API_URL: z.string().url().default("http://127.0.0.1:4200"),
    /** The agents' API_TOKEN. Needed when the agents API is not on this machine; sent as a bearer token. */
    AGENTS_API_TOKEN: z.string().min(24).optional(),
    /** Hedera JSON-RPC relay, for reading the contracts (pools, PolicyManager, BuyerLock). */
    HEDERA_JSON_RPC_URL: z.string().url().default("https://testnet.hashio.io/api"),
    /** Hedera mirror node, for token balances. */
    HEDERA_MIRROR_URL: z.string().url().default("https://testnet.mirrornode.hedera.com"),
    /** The public URL of this app, for absolute share-image links. */
    SITE_URL: z.string().url().default("https://taint0.vercel.app"),
  },

  /**
   * Specify your client-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars. To expose them to the client, prefix them with
   * `NEXT_PUBLIC_`.
   */
  client: {
    /** Reown (WalletConnect) project ID for AppKit — https://dashboard.reown.com */
    NEXT_PUBLIC_PROJECT_ID: z.string().min(1),
  },

  /**
   * You can't destruct `process.env` as a regular object in the Next.js edge runtimes (e.g.
   * middlewares) or client-side so we need to destruct manually.
   */
  runtimeEnv: {
    NODE_ENV: process.env.NODE_ENV,
    AGENTS_API_URL: process.env.AGENTS_API_URL,
    AGENTS_API_TOKEN: process.env.AGENTS_API_TOKEN,
    HEDERA_JSON_RPC_URL: process.env.HEDERA_JSON_RPC_URL,
    HEDERA_MIRROR_URL: process.env.HEDERA_MIRROR_URL,
    SITE_URL: process.env.SITE_URL,
    NEXT_PUBLIC_PROJECT_ID: process.env.NEXT_PUBLIC_PROJECT_ID,
  },
  /**
   * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially
   * useful for Docker builds.
   */
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  /**
   * Makes it so that empty strings are treated as undefined. `SOME_VAR: z.string()` and
   * `SOME_VAR=''` will throw an error.
   */
  emptyStringAsUndefined: true,
});
