import { LIMITS, requireCapability } from "../config";
import { canonicalJson, newId, sha256Hex } from "../crypto";
import { runGuest } from "../providers/guest";
import type { DvcJob, Proof, ProofPublicOutputs } from "../types";
import { fail, log, type Ctx } from "./common";

function usableAttestation(ctx: Ctx, attestationId: string) {
  const att = ctx.store.attestations.get(attestationId);
  if (!att || att.mode !== ctx.mode) fail("not_found", "Attestation not found.", 404);
  if (att.status !== "verified") fail("attestation_not_verified", "Attestation must be verified before generating a proof.", 409);
  if (att.simulated !== (ctx.mode === "demo")) fail("mode_mismatch", "Attestation simulation flag does not match the mode.", 409);
  if (Date.parse(att.expiresAt) <= ctx.now.getTime()) fail("attestation_expired", "Attestation expired. Re-verify to continue.", 410);
  const payload = ctx.store.payloads.get(att.id);
  if (!payload || !att.profile || !att.dataHash) fail("invalid_state", "Attestation data is incomplete.", 409);
  return { att, payload, profile: att.profile };
}

export async function startProof(ctx: Ctx, attestationId: string): Promise<Proof> {
  try {
    requireCapability(ctx.mode, "dvc", ctx.env);
    requireCapability(ctx.mode, "zkvmProof", ctx.env);
    const { att, payload, profile } = usableAttestation(ctx, attestationId);

    // One live proof per attestation: prevents replaying a verified attestation into many proofs.
    for (const p of ctx.store.proofs.values()) {
      if (p.attestationId === att.id && p.status !== "rejected" && p.status !== "failed") {
        fail("proof_exists", "A proof already exists for this attestation.", 409);
      }
    }

    const sub = await ctx.provider.submitDvcTask({ attestation: payload, profile, now: ctx.now });
    const simulated = ctx.mode === "demo";
    const job: DvcJob = {
      id: newId("job", ctx.mode),
      mode: ctx.mode,
      simulated,
      taskId: sub.taskId,
      programId: sub.programId,
      status: sub.status,
      submittedAt: ctx.now.toISOString(),
      updatedAt: ctx.now.toISOString(),
      error: null,
    };
    const proof: Proof = {
      id: newId("proof", ctx.mode),
      mode: ctx.mode,
      simulated,
      status: "pending",
      attestationId: att.id,
      subject: att.subject,
      dvcJob: job,
      proofHash: null,
      publicOutputs: null,
      verifiedAt: null,
      failureReason: null,
      createdAt: ctx.now.toISOString(),
      expiresAt: new Date(Math.min(Date.parse(att.expiresAt), ctx.now.getTime() + LIMITS.evidenceTtlMs)).toISOString(),
    };
    ctx.store.proofs.set(proof.id, proof);
    log(ctx, "proof.start", true, proof.id, `task=${job.taskId}`);
    // Demo tasks complete immediately; Live tasks are polled.
    return await refreshProof(ctx, proof.id);
  } catch (e) {
    log(ctx, "proof.start", false, null, (e as Error).message);
    throw e;
  }
}

/** Polls the DVC task while pending. Safe to call repeatedly. */
export async function refreshProof(ctx: Ctx, id: string): Promise<Proof> {
  const proof = ctx.store.proofs.get(id);
  if (!proof || proof.mode !== ctx.mode) fail("not_found", "Proof not found.", 404);
  if (proof.status !== "pending") return proof;
  const att = ctx.store.attestations.get(proof.attestationId);
  const payload = ctx.store.payloads.get(proof.attestationId);
  if (!att?.profile || !payload) fail("invalid_state", "Attestation data missing.", 409);

  const res = await ctx.provider.pollDvcTask({ taskId: proof.dvcJob.taskId, attestation: payload, profile: att.profile, now: ctx.now });
  proof.dvcJob.status = res.status;
  proof.dvcJob.updatedAt = ctx.now.toISOString();
  if (res.status === "error") {
    proof.status = "failed";
    proof.dvcJob.error = res.error;
    proof.failureReason = res.error ?? "DVC task failed.";
    log(ctx, "proof.poll", false, proof.id, proof.failureReason);
  } else if ((res.status === "done" || res.status === "simulated") && res.proofFixture) {
    ctx.store.blobs.set(proof.id, res.proofFixture);
    proof.proofHash = sha256Hex(res.proofFixture);
    proof.status = "received";
    if (proof.simulated && att.dataHash) {
      // Demo: run the guest in-process; clearly simulated, not zero-knowledge.
      proof.publicOutputs = runGuest(att.profile, new Date(proof.createdAt), att.dataHash, att.nonce);
    }
    log(ctx, "proof.poll", true, proof.id, "proof generated, awaiting verification");
  }
  return proof;
}

/** What the guest must have committed. Always recomputed server-side. */
export function expectedOutputs(ctx: Ctx, proof: Proof): ProofPublicOutputs {
  const att = ctx.store.attestations.get(proof.attestationId);
  if (!att?.profile || !att.dataHash) fail("invalid_state", "Attestation data missing.", 409);
  return runGuest(att.profile, new Date(proof.createdAt), att.dataHash, att.nonce);
}

export async function verifyProof(ctx: Ctx, id: string): Promise<{ proof: Proof; detail: string }> {
  try {
    requireCapability(ctx.mode, "proofVerification", ctx.env);
    const proof = ctx.store.proofs.get(id);
    if (!proof || proof.mode !== ctx.mode) fail("not_found", "Proof not found.", 404);
    if (proof.status === "verified") return { proof, detail: "Already verified." };
    if (proof.status === "pending") fail("invalid_state", "Proof is still being generated.", 409);
    if (proof.status !== "received") fail("invalid_state", `Proof is ${proof.status}.`, 409);
    if (Date.parse(proof.expiresAt) <= ctx.now.getTime()) fail("proof_expired", "Proof expired.", 410);
    const att = ctx.store.attestations.get(proof.attestationId);
    if (!att || att.status !== "verified") fail("attestation_not_verified", "Underlying attestation is not verified.", 409);

    const fixture = ctx.store.blobs.get(proof.id);
    if (!fixture) fail("invalid_state", "Proof payload missing.", 409);
    const res = await ctx.provider.verifyProof({ proofFixture: fixture, programId: proof.dvcJob.programId });

    const reject = (reason: string) => {
      proof.status = "rejected";
      proof.failureReason = reason;
      log(ctx, "proof.verify", false, proof.id, reason);
      return { proof, detail: reason };
    };
    if (!res.valid) return reject(res.detail || "Verifier rejected the proof.");

    const want = expectedOutputs(ctx, proof);
    if (proof.simulated) {
      // Demo guest output was computed in-process; confirm it still equals the recomputation.
      if (canonicalJson(proof.publicOutputs) !== canonicalJson(want)) return reject("Simulated outputs differ from recomputation.");
    } else {
      if (res.publicOutputs === null || res.publicOutputs === undefined) return reject("Verifier returned no public outputs, so the claim cannot be checked.");
      if (canonicalJson(res.publicOutputs) !== canonicalJson(want)) {
        return reject("Proof public outputs differ from the server recomputation (score, subject or nonce mismatch).");
      }
      proof.publicOutputs = want;
    }
    proof.status = "verified";
    proof.verifiedAt = ctx.now.toISOString();
    log(ctx, "proof.verify", true, proof.id, proof.simulated ? "verified (SIMULATED)" : "verified");
    return { proof, detail: res.detail };
  } catch (e) {
    log(ctx, "proof.verify", false, id, (e as Error).message);
    throw e;
  }
}

export function listProofs(ctx: Ctx, subject?: string): Proof[] {
  return [...ctx.store.proofs.values()]
    .filter((p) => p.mode === ctx.mode && (!subject || p.subject.username.toLowerCase() === subject.toLowerCase()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100);
}

export function getProof(ctx: Ctx, id: string): Proof {
  const p = ctx.store.proofs.get(id);
  if (!p || p.mode !== ctx.mode) fail("not_found", "Proof not found.", 404);
  return p;
}
