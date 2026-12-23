import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { isDemoId } from "@/lib/crypto";
import { sanitizeId } from "@/lib/security";
import { verifyAttestation } from "@/lib/services/attestations";
import { makeCtx, publicAttestation } from "@/lib/services/common";

export const dynamic = "force-dynamic";

/** Verification is recomputed server-side. No client "verified" flag is read. */
export const POST = handle<{ id: string }>({ bucket: "att-verify", perMinute: 20, mutation: true }, async (_req, params) => {
  const id = sanitizeId(params.id);
  const { attestation, checks } = await verifyAttestation(makeCtx(isDemoId(id) ? "demo" : "live"), id);
  return NextResponse.json({ attestation: publicAttestation(attestation), checks });
});
