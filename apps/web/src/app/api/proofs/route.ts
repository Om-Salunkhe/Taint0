import { NextResponse } from "next/server";
import { MOCK_PROOFS } from "@/lib/mock/data";

interface ProofRequestBody {
  passportCode?: string;
  proofType?: string;
  holdId?: string;
  amountInr?: number;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code")?.trim();

  if (code) {
    const proof = MOCK_PROOFS[code] ?? null;
    return NextResponse.json({ found: Boolean(proof), proof });
  }

  return NextResponse.json({
    passports: Object.values(MOCK_PROOFS),
    proofsByCode: MOCK_PROOFS,
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as ProofRequestBody;
    const { passportCode, proofType } = body;

    if (proofType === "freeze_claim") {
      return NextResponse.json({
        verified: true,
        proofType: "freeze_claim",
        holdId: body.holdId ?? "HOLD-HDFC-882109",
        frozenAmountInr: body.amountInr ?? 25000,
        lienTimestamp: Date.now() - 120000,
        cyberPoliceReference: "NCRB-CYBER-2026-90412",
        hashScanTx: "0xfe89a024cb5110aa",
      });
    }

    const proof =
      (passportCode ? MOCK_PROOFS[passportCode] : undefined) ??
      MOCK_PROOFS["ZKTLS-HDFC-9941"]!;

    return NextResponse.json({
      verified: proof.valid,
      proof,
      attestation: {
        issuer: "Reclaim Protocol zkTLS Notary",
        timestamp: Date.now(),
        signature:
          "0x7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Invalid proof payload" },
      { status: 400 },
    );
  }
}
