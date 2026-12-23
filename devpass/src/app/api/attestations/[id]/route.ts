import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { isDemoId } from "@/lib/crypto";
import { sanitizeId } from "@/lib/security";
import { getAttestation } from "@/lib/services/attestations";
import { makeCtx, publicAttestation } from "@/lib/services/common";

export const dynamic = "force-dynamic";

export const GET = handle<{ id: string }>({ bucket: "att-read", perMinute: 60 }, async (_req, params) => {
  const id = sanitizeId(params.id);
  const att = getAttestation(makeCtx(isDemoId(id) ? "demo" : "live"), id);
  return NextResponse.json({ attestation: publicAttestation(att) });
});
