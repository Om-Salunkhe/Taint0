"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import type { ProofRecord } from "@taintzero/types";

export interface PassportCatalogResponse {
  passports: ProofRecord[];
  proofsByCode: Record<string, ProofRecord>;
}

export interface GeneratedProofResponse {
  verified: boolean;
  proof: ProofRecord;
  attestation: {
    issuer: string;
    timestamp: number;
    signature: string;
  };
}

export function usePassportCatalog() {
  return useQuery<PassportCatalogResponse>({
    queryKey: ["passports", "catalog"],
    queryFn: async () => {
      const res = await fetch("/api/proofs");
      if (!res.ok) throw new Error("Failed to fetch passport catalog");
      return (await res.json()) as PassportCatalogResponse;
    },
    staleTime: 60000,
  });
}

export function useVerifyPassport(code: string) {
  const trimmed = code.trim();
  return useQuery<{ found: boolean; proof: ProofRecord | null }>({
    queryKey: ["passports", "verify", trimmed],
    queryFn: async () => {
      const res = await fetch(
        `/api/proofs?code=${encodeURIComponent(trimmed)}`,
      );
      if (!res.ok) throw new Error("Failed to verify passport");
      return (await res.json()) as {
        found: boolean;
        proof: ProofRecord | null;
      };
    },
    enabled: trimmed.length > 0,
  });
}

export function useGenerateProof() {
  return useMutation<GeneratedProofResponse, Error, { passportCode: string }>({
    mutationFn: async ({ passportCode }) => {
      const res = await fetch("/api/proofs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passportCode }),
      });
      if (!res.ok) throw new Error("Failed to generate zkTLS proof");
      return (await res.json()) as GeneratedProofResponse;
    },
  });
}
