import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { isDemoId } from "@/lib/crypto";
import { sanitizeId } from "@/lib/security";
import { makeCtx } from "@/lib/services/common";
import { getProof, refreshProof } from "@/lib/services/proofs";

export const dynamic = "force-dynamic";

/** Polls the DVC task when the proof is still pending. */
export const GET = handle<{ id: string }>({ bucket: "proof-read", perMinute: 60 }, async (_req, params) => {
  const id = sanitizeId(params.id);
  const ctx = makeCtx(isDemoId(id) ? "demo" : "live");
  getProof(ctx, id);
  const proof = await refreshProof(ctx, id);
  return NextResponse.json({ proof });
});
