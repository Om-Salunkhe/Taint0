import type { EnsIdentitiesResponse } from "@taintzero/types";
import { agentsFetch } from "@/server/agents";
import { ok, route } from "@/server/api";
import { memo } from "@/server/memo";

export const dynamic = "force-dynamic";

/** Every ENS lookup is a few Sepolia RPC reads; the identities change rarely. */
const ENS_TTL_MS = 30_000;

/** The agents' ENS identities (Sepolia ENSv2), verified by the agents: owned accounts, ERC-8004 link, status. */
export const GET = route(async (request) =>
  ok(request, await memo("ens-identities", ENS_TTL_MS, () => agentsFetch<EnsIdentitiesResponse>("/ens")), "revalidate"),
);
