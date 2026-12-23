import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { isDemoId } from "@/lib/crypto";
import { sanitizeId } from "@/lib/security";
import { makeCtx } from "@/lib/services/common";
import { verifyProof } from "@/lib/services/proofs";

export const dynamic = "force-dynamic";

export const POST = handle<{ id: string }>({ bucket: "proof-verify", perMinute: 20, mutation: true }, async (_req, params) => {
  const id = sanitizeId(params.id);
  const { proof, detail } = await verifyProof(makeCtx(isDemoId(id) ? "demo" : "live"), id);
  return NextResponse.json({ proof, detail });
});
