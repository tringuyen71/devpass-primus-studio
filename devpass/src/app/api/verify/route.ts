import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import { readJson } from "@/lib/api";
import { audit, sanitizeId } from "@/lib/security";
import { getStore } from "@/lib/store";
import { verifyPublicId } from "@/lib/services/verify";

export const dynamic = "force-dynamic";

function run(rawId: unknown) {
  const id = sanitizeId(rawId);
  const result = verifyPublicId(getStore(), id, new Date());
  audit({ mode: result.mode ?? "live", action: "public.verify", ok: result.outcome === "valid" || result.outcome === "valid_simulated", targetId: id, detail: `outcome=${result.outcome}` });
  return NextResponse.json({ result });
}

/** Public verification by passport, proof or attestation id. Read-only. */
export const GET = handle({ bucket: "verify", perMinute: 30 }, async (req) => run(req.nextUrl.searchParams.get("id")));

export const POST = handle({ bucket: "verify", perMinute: 30, mutation: true }, async (req) => {
  const body = await readJson(req, z.object({ id: z.string().min(1).max(128) }));
  return run(body.id);
});
