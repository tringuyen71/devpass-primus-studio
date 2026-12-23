import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, modeFromQuery, ModeSchema, PrimusAttestationSchema, readJson, IdSchema, UsernameSchema } from "@/lib/api";
import { sanitizeId, sanitizeUsername } from "@/lib/security";
import { listAttestations, startAttestation, submitAttestation } from "@/lib/services/attestations";
import { makeCtx, publicAttestation } from "@/lib/services/common";

export const dynamic = "force-dynamic";
// Inline Live attestation waits for the zkTLS session. Netlify's synchronous limit is 60 s.
export const maxDuration = 60;

const Body = z.object({
  mode: ModeSchema,
  username: UsernameSchema.optional(),
  /** Live only. "backend" (default, primary) or "extension" (optional browser path). */
  method: z.enum(["backend", "extension"]).optional(),
  /** Live only: attach the browser zkTLS result to an existing pending attestation. */
  attestationId: IdSchema.optional(),
  attestation: PrimusAttestationSchema.optional(),
});

export const POST = handle({ bucket: "att-write", perMinute: 20, mutation: true }, async (req) => {
  const body = await readJson(req, Body);
  const ctx = makeCtx(body.mode);
  if (body.attestationId || body.attestation) {
    if (!body.attestationId || !body.attestation) {
      return NextResponse.json({ error: { code: "validation_error", message: "attestationId and attestation must be sent together." } }, { status: 400 });
    }
    const att = submitAttestation(ctx, sanitizeId(body.attestationId), body.attestation);
    return NextResponse.json({ attestation: publicAttestation(att) });
  }
  const username = sanitizeUsername(body.username);
  const res = await startAttestation(ctx, username, body.method ?? "backend");
  return NextResponse.json(
    {
      attestation: publicAttestation(res.attestation),
      challenge: { id: res.challenge.id, nonce: res.challenge.nonce, issuedAt: res.challenge.issuedAt, expiresAt: res.challenge.expiresAt },
      signedRequest: res.signedRequest,
      appId: res.appId,
      checks: res.checks,
      instructions: res.instructions,
    },
    { status: 201 },
  );
});

export const GET = handle({ bucket: "att-read", perMinute: 60 }, async (req) => {
  const mode = modeFromQuery(req);
  const subject = req.nextUrl.searchParams.get("subject");
  const list = listAttestations(makeCtx(mode), subject ? sanitizeUsername(subject) : undefined);
  return NextResponse.json({ mode, attestations: list.map(publicAttestation) });
});
