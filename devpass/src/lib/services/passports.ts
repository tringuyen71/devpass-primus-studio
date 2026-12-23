import { LIMITS, requireCapability } from "../config";
import { canonicalJson, newId, sha256Hex } from "../crypto";
import { deriveCredentials, evaluateEligibility } from "../credentials";
import { computeScore } from "../scoring";
import type { CredentialId, Passport } from "../types";
import { fail, log, sameSubject, type Ctx } from "./common";

export function passportDigest(p: Omit<Passport, "integrityHash">): string {
  return sha256Hex(canonicalJson(p));
}

export function issuePassport(
  ctx: Ctx,
  input: { proofId: string; holder?: string; revealInputs?: boolean },
): Passport {
  try {
    requireCapability(ctx.mode, "passportIssuance", ctx.env);
    const proof = ctx.store.proofs.get(input.proofId);
    if (!proof || proof.mode !== ctx.mode) fail("not_found", "Proof not found.", 404);
    if (proof.status !== "verified" || !proof.publicOutputs) fail("proof_not_verified", "Proof must be verified before issuing a passport.", 409);
    if (Date.parse(proof.expiresAt) <= ctx.now.getTime()) fail("proof_expired", "Proof expired.", 410);

    const att = ctx.store.attestations.get(proof.attestationId);
    if (!att || att.status !== "verified" || !att.profile) fail("attestation_not_verified", "Attestation is not verified.", 409);
    if (Date.parse(att.expiresAt) <= ctx.now.getTime()) fail("attestation_expired", "Attestation expired.", 410);
    if (proof.simulated !== att.simulated || proof.simulated !== (ctx.mode === "demo")) {
      fail("mode_mismatch", "Simulation flags of proof, attestation and mode must agree.", 409);
    }

    // Subject binding: attestation subject == proof subject == proof public output == holder.
    if (!sameSubject(att.subject, proof.subject)) fail("subject_mismatch", "Attestation and proof subjects differ.", 409);
    if (proof.publicOutputs.subject !== att.subject.username.toLowerCase() || proof.publicOutputs.githubId !== att.subject.githubId) {
      fail("subject_mismatch", "Proof output is bound to a different GitHub account.", 409);
    }
    if (proof.publicOutputs.attestationHash !== att.dataHash || proof.publicOutputs.nonce !== att.nonce) {
      fail("proof_binding_mismatch", "Proof is not bound to this attestation.", 409);
    }
    const holder = `github:${att.subject.username.toLowerCase()}`;
    if (input.holder !== undefined && input.holder.toLowerCase() !== holder) {
      fail("holder_mismatch", `Passport holder must be ${holder}.`, 409);
    }
    for (const p of ctx.store.passports.values()) {
      if (p.proofId === proof.id && !p.revokedAt) fail("passport_exists", "A passport was already issued for this proof.", 409);
    }

    // Score is recomputed, never taken from the client. It must equal the proven value.
    const score = computeScore(att.profile, new Date(proof.createdAt));
    if (score.total !== proof.publicOutputs.score) fail("score_mismatch", "Recomputed score differs from the proven score.", 409);

    const eligibility = evaluateEligibility(att.profile, score, new Date(proof.createdAt));
    const provenLevels: Partial<Record<CredentialId, number>> = {};
    for (const c of proof.publicOutputs.credentials) provenLevels[c.id] = c.level;
    const credentials = deriveCredentials(
      eligibility,
      {
        mode: ctx.mode,
        attestation: { verified: true, simulated: att.simulated, expiresAt: att.expiresAt },
        proof: { verified: true, simulated: proof.simulated, expiresAt: proof.expiresAt, provenLevels },
      },
      ctx.now,
    );

    const expiresAt = new Date(
      Math.min(ctx.now.getTime() + LIMITS.passportTtlMs, Date.parse(att.expiresAt), Date.parse(proof.expiresAt)),
    ).toISOString();
    const body: Omit<Passport, "integrityHash"> = {
      id: newId("pp", ctx.mode),
      mode: ctx.mode,
      simulated: ctx.mode === "demo",
      subject: att.subject,
      holder,
      score: score.total,
      tier: score.tier,
      breakdown: score,
      credentials,
      attestationId: att.id,
      proofId: proof.id,
      issuedAt: ctx.now.toISOString(),
      expiresAt,
      revokedAt: null,
      disclosure: { revealInputs: input.revealInputs === true },
    };
    const passport: Passport = { ...body, integrityHash: passportDigest(body) };
    ctx.store.passports.set(passport.id, passport);
    log(ctx, "passport.issue", true, passport.id, `subject=${att.subject.username} score=${score.total}`);
    return passport;
  } catch (e) {
    log(ctx, "passport.issue", false, input.proofId, (e as Error).message);
    throw e;
  }
}

export function listPassports(ctx: Ctx, subject?: string): Passport[] {
  return [...ctx.store.passports.values()]
    .filter((p) => p.mode === ctx.mode && (!subject || p.subject.username.toLowerCase() === subject.toLowerCase()))
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
    .slice(0, 50);
}

export function getPassport(ctx: Ctx, id: string): Passport {
  const p = ctx.store.passports.get(id);
  if (!p || p.mode !== ctx.mode) fail("not_found", "Passport not found.", 404);
  return p;
}
