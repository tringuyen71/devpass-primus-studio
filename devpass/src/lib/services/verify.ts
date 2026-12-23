/**
 * Public verification by passport / proof / attestation id.
 *
 * Never assumes validity: every check is recomputed from stored records, and
 * the outcome is "valid" only if every check passes. Demo records can at best
 * be "valid_simulated".
 */
import { LIMITS } from "../config";
import { isDemoId } from "../crypto";
import type { Store } from "../store";
import type { Attestation, Passport, Proof, VerificationCheck, VerificationResult, VerifyOutcome } from "../types";
import { passportDigest } from "./passports";

const chk = (id: string, label: string, passed: boolean, detail: string): VerificationCheck => ({ id, label, passed, detail });

function freshnessOf(att: Attestation | undefined, issuedAt: string, expiresAt: string, now: Date) {
  const issued = Date.parse(issuedAt);
  const ageSeconds = Math.max(0, Math.round((now.getTime() - issued) / 1000));
  const attAge = att?.attestedAt ? now.getTime() - Date.parse(att.attestedAt) : Number.POSITIVE_INFINITY;
  return {
    issuedAt,
    expiresAt,
    ageSeconds,
    maxAgeSeconds: Math.round(LIMITS.passportTtlMs / 1000),
    stale: !(attAge <= LIMITS.staleAfterMs),
    expired: Date.parse(expiresAt) <= now.getTime(),
  };
}

function attestationChecks(att: Attestation | undefined, now: Date): VerificationCheck[] {
  if (!att) return [chk("attestation_exists", "Attestation record exists", false, "Referenced attestation not found.")];
  return [
    chk("attestation_exists", "Attestation record exists", true, att.id),
    chk("attestation_verified", "Attestation verified", att.status === "verified" && att.verifiedAt !== null, `Status: ${att.status}.`),
    chk("attestation_unexpired", "Attestation not expired", Date.parse(att.expiresAt) > now.getTime(), `Expires ${att.expiresAt}.`),
    chk("attestation_flag", "Simulation flag consistent", att.simulated === (att.mode === "demo") && att.simulated === isDemoId(att.id), att.simulated ? "Marked SIMULATED (Demo)." : "Live record."),
  ];
}

function proofChecks(proof: Proof | undefined, att: Attestation | undefined, now: Date): VerificationCheck[] {
  if (!proof) return [chk("proof_exists", "Proof record exists", false, "Referenced proof not found.")];
  const out = proof.publicOutputs;
  return [
    chk("proof_exists", "Proof record exists", true, proof.id),
    chk("proof_verified", "Proof verified", proof.status === "verified" && proof.verifiedAt !== null, `Status: ${proof.status}.`),
    chk("proof_unexpired", "Proof not expired", Date.parse(proof.expiresAt) > now.getTime(), `Expires ${proof.expiresAt}.`),
    chk("proof_flag", "Simulation flag consistent", proof.simulated === (proof.mode === "demo") && proof.simulated === isDemoId(proof.id), proof.simulated ? "Marked SIMULATED (Demo)." : "Live record."),
    chk("proof_binding", "Proof bound to attestation", !!att && proof.attestationId === att.id && !!out && out.attestationHash === att.dataHash && out.nonce === att.nonce, "Public outputs reference this attestation hash and nonce."),
    chk(
      "subject_binding",
      "Subject binding",
      !!att &&
        !!out &&
        proof.subject.username.toLowerCase() === att.subject.username.toLowerCase() &&
        proof.subject.githubId === att.subject.githubId &&
        out.subject === att.subject.username.toLowerCase() &&
        out.githubId === att.subject.githubId,
      "Attestation subject, proof subject and proof output name the same GitHub account.",
    ),
  ];
}

function passportChecks(pp: Passport, store: Store, now: Date): VerificationCheck[] {
  const { integrityHash, ...body } = pp;
  const att = store.attestations.get(pp.attestationId);
  const proof = store.proofs.get(pp.proofId);
  return [
    chk("integrity", "Passport integrity hash", passportDigest(body) === integrityHash, "Digest of the stored passport body matches. (A digest, not an issuer signature.)"),
    chk("not_revoked", "Passport not revoked", pp.revokedAt === null, pp.revokedAt ? `Revoked ${pp.revokedAt}.` : "Not revoked."),
    chk("passport_unexpired", "Passport not expired", Date.parse(pp.expiresAt) > now.getTime(), `Expires ${pp.expiresAt}.`),
    chk("passport_flag", "Simulation flag consistent", pp.simulated === (pp.mode === "demo") && pp.simulated === isDemoId(pp.id), pp.simulated ? "Marked SIMULATED (Demo)." : "Live record."),
    ...attestationChecks(att, now),
    ...proofChecks(proof, att, now),
    chk(
      "passport_binding",
      "Passport bound to proof and holder",
      !!proof?.publicOutputs &&
        proof.id === pp.proofId &&
        proof.publicOutputs.score === pp.score &&
        proof.publicOutputs.tier === pp.tier.id &&
        pp.holder === `github:${pp.subject.username.toLowerCase()}` &&
        !!att &&
        att.subject.username.toLowerCase() === pp.subject.username.toLowerCase(),
      "Score, tier and holder match the verified proof and attestation subject.",
    ),
  ];
}

function outcome(checks: VerificationCheck[], simulated: boolean, expired: boolean, stale: boolean): VerifyOutcome {
  const failed = checks.filter((c) => !c.passed);
  if (failed.length > 0) {
    const onlyExpiry = failed.every((c) => c.id.endsWith("unexpired"));
    return onlyExpiry && expired ? "expired" : "invalid";
  }
  if (stale) return "stale";
  return simulated ? "valid_simulated" : "valid";
}

const SUMMARY: Record<VerifyOutcome, string> = {
  valid: "All checks passed. This record is verified.",
  valid_simulated: "All checks passed, but this is DEMO data. Simulated: not verified by Primus.",
  invalid: "One or more checks failed. Do not trust this record.",
  expired: "This record has expired. Ask the holder to re-verify.",
  stale: "Checks passed but the underlying attestation is older than 7 days. Ask the holder to re-verify.",
  not_found: "No record with this ID exists on this server. It may have been lost on restart (in-memory store) or never existed.",
  unverifiable: "This ID could not be recognised.",
};

export function verifyPublicId(store: Store, id: string, now: Date): VerificationResult {
  const base = { id, checkedAt: now.toISOString() };
  const done = (
    kind: VerificationResult["kind"],
    out: VerifyOutcome,
    rec: { mode: VerificationResult["mode"]; simulated: boolean },
    checks: VerificationCheck[],
    subject: VerificationResult["subject"],
    freshness: VerificationResult["freshness"],
  ): VerificationResult => ({ ...base, kind, outcome: out, mode: rec.mode, simulated: rec.simulated, checks, subject, freshness, summary: SUMMARY[out] });

  const pp = store.passports.get(id);
  if (pp) {
    const checks = passportChecks(pp, store, now);
    const att = store.attestations.get(pp.attestationId);
    const f = freshnessOf(att, pp.issuedAt, pp.expiresAt, now);
    checks.push(chk("freshness", "Attestation freshness (<= 7 days)", !f.stale, f.stale ? "Underlying attestation is stale." : "Attestation is recent."));
    const core = checks.filter((c) => c.id !== "freshness");
    return done("passport", outcome(core, pp.simulated, f.expired, f.stale), pp, checks, pp.subject, f);
  }
  const proof = store.proofs.get(id);
  if (proof) {
    const att = store.attestations.get(proof.attestationId);
    const checks = [...attestationChecks(att, now), ...proofChecks(proof, att, now)];
    const f = freshnessOf(att, proof.createdAt, proof.expiresAt, now);
    return done("proof", outcome(checks, proof.simulated, f.expired, f.stale), proof, checks, proof.subject, f);
  }
  const att = store.attestations.get(id);
  if (att) {
    const checks = attestationChecks(att, now);
    checks.push(chk("signature_recorded", "Signature recorded once", att.signatureHash !== null, att.signatureHash ? "Signature hash registered for replay protection." : "No verified signature recorded."));
    const f = freshnessOf(att, att.createdAt, att.expiresAt, now);
    return done("attestation", outcome(checks, att.simulated, f.expired, f.stale), att, checks, att.subject, f);
  }
  const looksKnown = /^(sim_|demo_)?(pp|proof|att)_/.test(id);
  return {
    ...base,
    kind: "unknown",
    outcome: looksKnown ? "not_found" : "unverifiable",
    mode: isDemoId(id) ? "demo" : null,
    simulated: isDemoId(id),
    checks: [chk("exists", "Record exists", false, "No passport, proof or attestation has this ID.")],
    subject: null,
    freshness: null,
    summary: looksKnown ? SUMMARY.not_found : SUMMARY.unverifiable,
    checkedAt: now.toISOString(),
  };
}
