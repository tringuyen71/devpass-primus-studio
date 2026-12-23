import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, IdSchema, modeFromQuery, ModeSchema, readJson } from "@/lib/api";
import { sanitizeId, sanitizeUsername } from "@/lib/security";
import { makeCtx } from "@/lib/services/common";
import { listProofs, startProof } from "@/lib/services/proofs";

export const dynamic = "force-dynamic";

const Body = z.object({ mode: ModeSchema, attestationId: IdSchema });

export const POST = handle({ bucket: "proof-write", perMinute: 10, mutation: true }, async (req) => {
  const body = await readJson(req, Body);
  const proof = await startProof(makeCtx(body.mode), sanitizeId(body.attestationId));
  return NextResponse.json({ proof }, { status: 201 });
});

export const GET = handle({ bucket: "proof-read", perMinute: 60 }, async (req) => {
  const mode = modeFromQuery(req);
  const subject = req.nextUrl.searchParams.get("subject");
  return NextResponse.json({ mode, proofs: listProofs(makeCtx(mode), subject ? sanitizeUsername(subject) : undefined) });
});
