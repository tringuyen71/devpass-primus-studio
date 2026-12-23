import { describe, expect, it } from "vitest";
import { CapabilityUnavailableError, getCapabilities, liveCapabilities, readEnv } from "@/lib/config";
import { startAttestation, submitAttestation, verifyAttestation } from "@/lib/services/attestations";
import { issuePassport } from "@/lib/services/passports";
import { expectedOutputs, startProof, verifyProof } from "@/lib/services/proofs";
import { verifyPublicId } from "@/lib/services/verify";
import { canonicalJson } from "@/lib/crypto";
import { DEMO_DEFAULT_USERNAME } from "@/lib/demo-data";
import { createLiveProvider } from "@/lib/providers/live";
import { fakeLiveProvider, liveCtx, livePayload, signPayload, demoCtx, NOW } from "./helpers";
import type { Ctx } from "@/lib/services/common";

async function demoPipeline(ctx: Ctx) {
  const { attestation } = await startAttestation(ctx, DEMO_DEFAULT_USERNAME);
  await verifyAttestation(ctx, attestation.id);
  const proof = await startProof(ctx, attestation.id);
  await verifyProof(ctx, proof.id);
  const passport = issuePassport(ctx, { proofId: proof.id });
  return { attestation, proof, passport };
}

describe("Demo mode", () => {
  it("runs the full pipeline with watermarked simulated ids", async () => {
    const ctx = demoCtx();
    const { attestation, proof, passport } = await demoPipeline(ctx);
    expect(attestation.id.startsWith("sim_")).toBe(true);
    expect(proof.id.startsWith("sim_")).toBe(true);
    expect(passport.id.startsWith("demo_")).toBe(true);
    expect(passport.simulated).toBe(true);
    expect(passport.credentials.filter((c) => c.status === "verified").every((c) => c.simulated)).toBe(true);
    const r = verifyPublicId(ctx.store, passport.id, NOW);
    expect(r.outcome).toBe("valid_simulated");
    expect(r.simulated).toBe(true);
  });

  it("a Demo passport is never plain 'valid'", async () => {
    const ctx = demoCtx();
    const { passport, attestation, proof } = await demoPipeline(ctx);
    for (const id of [passport.id, attestation.id, proof.id]) {
      expect(verifyPublicId(ctx.store, id, NOW).outcome).not.toBe("valid");
    }
  });
});

describe("Live mode without configuration", () => {
  const env = readEnv({});
  it("reports every upstream capability as unavailable with missing env names", () => {
    const caps = liveCapabilities(env);
    expect(caps.zktlsAttestation.available).toBe(false);
    expect(caps.zktlsAttestation.missingEnv).toEqual(["PRIMUS_APP_SECRET"]);
    expect(caps.dvc.available).toBe(false);
    expect(caps.zkvmProof.available).toBe(false);
    expect(caps.proofVerification.missingEnv).toEqual(["PRIMUS_VERIFIER_ENDPOINT"]);
    expect(caps.passportIssuance.available).toBe(false);
    expect(caps.onchain.available).toBe(false);
    expect(getCapabilities(env).liveConfigured).toBe(false);
  });

  it("throws capability_unavailable and never fabricates an attestation", async () => {
    const ctx: Ctx = { ...demoCtx(), mode: "live", env, provider: createLiveProvider(env) };
    await expect(startAttestation(ctx, "someone")).rejects.toBeInstanceOf(CapabilityUnavailableError);
    expect(ctx.store.attestations.size).toBe(0);
  });

  it("cannot issue a passport or verify a proof", async () => {
    const ctx: Ctx = { ...demoCtx(), mode: "live", env, provider: createLiveProvider(env) };
    expect(() => issuePassport(ctx, { proofId: "proof_abcdefgh" })).toThrow(CapabilityUnavailableError);
    await expect(verifyProof(ctx, "proof_abcdefgh")).rejects.toBeInstanceOf(CapabilityUnavailableError);
  });

  it("a Demo record is not found in Live mode", async () => {
    const demo = demoCtx();
    const { attestation } = await startAttestation(demo, DEMO_DEFAULT_USERNAME);
    const live: Ctx = { ...demo, mode: "live", env: readEnv({}) };
    await expect(verifyAttestation(live, attestation.id)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("Live attestation security (test attestor key)", () => {
  const provider = fakeLiveProvider();

  async function begin() {
    const ctx = liveCtx(provider);
    const res = await startAttestation(ctx, "octo-live", "extension");
    return { ctx, res };
  }

  it("accepts a correctly signed, fresh, bound attestation", async () => {
    const { ctx, res } = await begin();
    const payload = await signPayload(livePayload(res.challenge, provider.profile));
    submitAttestation(ctx, res.attestation.id, payload);
    const out = await verifyAttestation(ctx, res.attestation.id);
    expect(out.attestation.status).toBe("verified");
    expect(out.attestation.simulated).toBe(false);
    expect(out.checks.every((c) => c.passed)).toBe(true);
  });

  it("rejects a signature from the wrong signer (forgery)", async () => {
    const { ctx, res } = await begin();
    const forged = { ...livePayload(res.challenge, provider.profile), signatures: ["0x" + "ab".repeat(65)] };
    submitAttestation(ctx, res.attestation.id, forged);
    const out = await verifyAttestation(ctx, res.attestation.id);
    expect(out.attestation.status).toBe("rejected");
    expect(out.checks.find((c) => c.id === "signature")?.passed).toBe(false);
  });

  it("rejects tampering after signing", async () => {
    const { ctx, res } = await begin();
    const signed = await signPayload(livePayload(res.challenge, provider.profile));
    submitAttestation(ctx, res.attestation.id, { ...signed, data: JSON.stringify({ login: provider.profile.username, id: provider.profile.githubId, extra: 1 }) });
    const out = await verifyAttestation(ctx, res.attestation.id);
    expect(out.attestation.status).toBe("rejected");
  });

  it("rejects subject mismatch (attestation about another account)", async () => {
    const { ctx, res } = await begin();
    const payload = await signPayload(
      livePayload(res.challenge, provider.profile, { data: JSON.stringify({ login: "someone-else", id: 42 }) }),
    );
    submitAttestation(ctx, res.attestation.id, payload);
    const out = await verifyAttestation(ctx, res.attestation.id);
    expect(out.attestation.status).toBe("rejected");
    expect(out.checks.find((c) => c.id === "subject_login")?.passed).toBe(false);
    expect(out.checks.find((c) => c.id === "subject_id")?.passed).toBe(false);
  });

  it("rejects a wrong nonce (replay of an attestation made for another challenge)", async () => {
    const { ctx, res } = await begin();
    const other = { ...res.challenge, nonce: "00".repeat(16) };
    const payload = await signPayload(livePayload(other, provider.profile, { recipient: livePayload(res.challenge, provider.profile).recipient }));
    submitAttestation(ctx, res.attestation.id, payload);
    const out = await verifyAttestation(ctx, res.attestation.id);
    expect(out.attestation.status).toBe("rejected");
    expect(out.checks.find((c) => c.id === "nonce")?.passed).toBe(false);
  });

  it("rejects a stale attestation (older than the max age)", async () => {
    const { ctx, res } = await begin();
    const old = NOW.getTime() - 3 * 24 * 3600 * 1000;
    const payload = await signPayload(livePayload(res.challenge, provider.profile, {}, old));
    submitAttestation(ctx, res.attestation.id, payload);
    const out = await verifyAttestation(ctx, res.attestation.id);
    expect(out.attestation.status).toBe("rejected");
    expect(out.checks.find((c) => c.id === "freshness")?.passed).toBe(false);
  });

  it("rejects a source URL that is not the user's GitHub endpoint", async () => {
    const { ctx, res } = await begin();
    const payload = await signPayload(livePayload(res.challenge, provider.profile, { request: { url: "https://evil.example/users/octo-live", header: "{}", method: "GET", body: "" } }));
    submitAttestation(ctx, res.attestation.id, payload);
    const out = await verifyAttestation(ctx, res.attestation.id);
    expect(out.checks.find((c) => c.id === "source")?.passed).toBe(false);
  });

  it("challenges are single use and expire", async () => {
    const { ctx, res } = await begin();
    const payload = await signPayload(livePayload(res.challenge, provider.profile));
    submitAttestation(ctx, res.attestation.id, payload);
    await verifyAttestation(ctx, res.attestation.id);
    expect(ctx.store.challenges.get(res.challenge.id)?.usedAt).not.toBeNull();

    const late = { ...ctx, now: new Date(NOW.getTime() + 11 * 60 * 1000) };
    const second = await startAttestation({ ...late, now: NOW }, "octo-live", "extension");
    const p2 = await signPayload(livePayload(second.challenge, provider.profile));
    submitAttestation({ ...late, now: NOW }, second.attestation.id, p2);
    await expect(verifyAttestation(late, second.attestation.id)).rejects.toMatchObject({ code: "challenge_expired" });
  });

  it("rejects reuse of an accepted signature in a second attestation", async () => {
    const { ctx, res } = await begin();
    const payload = await signPayload(livePayload(res.challenge, provider.profile));
    submitAttestation(ctx, res.attestation.id, payload);
    await verifyAttestation(ctx, res.attestation.id);

    const second = await startAttestation(ctx, "octo-live", "extension");
    submitAttestation(ctx, second.attestation.id, payload); // same payload, same signature
    const out = await verifyAttestation(ctx, second.attestation.id);
    expect(out.attestation.status).toBe("rejected");
    expect(out.checks.find((c) => c.id === "replay")?.passed).toBe(false);
  });

  it("Live passports require a verified proof with matching outputs; forged scores are rejected", async () => {
    const { ctx, res } = await begin();
    submitAttestation(ctx, res.attestation.id, await signPayload(livePayload(res.challenge, provider.profile)));
    await verifyAttestation(ctx, res.attestation.id);
    const proof = await startProof(ctx, res.attestation.id);
    expect(proof.status).toBe("received");

    // Verifier claims a higher score than the server recomputation.
    const want = expectedOutputs(ctx, proof);
    const forged = { ...ctx, provider: { ...provider, verifyProof: async () => ({ valid: true, publicOutputs: { ...want, score: want.score + 100 }, detail: "x" }) } };
    const bad = await verifyProof(forged, proof.id);
    expect(bad.proof.status).toBe("rejected");
    expect(() => issuePassport(ctx, { proofId: proof.id })).toThrow(/verified/);
  });

  it("issues a Live passport only after honest proof verification, and public verify says valid", async () => {
    const { ctx, res } = await begin();
    submitAttestation(ctx, res.attestation.id, await signPayload(livePayload(res.challenge, provider.profile)));
    await verifyAttestation(ctx, res.attestation.id);
    const proof = await startProof(ctx, res.attestation.id);
    const honest = { ...ctx, provider: { ...provider, verifyProof: async () => ({ valid: true, publicOutputs: JSON.parse(canonicalJson(expectedOutputs(ctx, proof))) as unknown, detail: "ok" }) } };
    expect((await verifyProof(honest, proof.id)).proof.status).toBe("verified");

    expect(() => issuePassport(ctx, { proofId: proof.id, holder: "github:someone-else" })).toThrow(/holder/i);
    const pp = issuePassport(ctx, { proofId: proof.id, holder: "github:octo-live" });
    expect(pp.simulated).toBe(false);
    expect(pp.id.startsWith("demo_")).toBe(false);
    const r = verifyPublicId(ctx.store, pp.id, NOW);
    expect(r.outcome).toBe("valid");
    expect(r.checks.every((c) => c.passed)).toBe(true);

    // Tampered record is detected by public verification.
    ctx.store.passports.get(pp.id)!.score += 50;
    expect(verifyPublicId(ctx.store, pp.id, NOW).outcome).toBe("invalid");
  });
});

describe("public verification never assumes validity", () => {
  it("unknown ids are not_found / unverifiable", () => {
    const ctx = demoCtx();
    expect(verifyPublicId(ctx.store, "pp_doesnotexist", NOW).outcome).toBe("not_found");
    expect(verifyPublicId(ctx.store, "garbage_input_here", NOW).outcome).toBe("unverifiable");
  });

  it("expired and stale records are reported as such", async () => {
    const ctx = demoCtx();
    const { passport } = await demoPipeline(ctx);
    const stale = new Date(NOW.getTime() + 8 * 24 * 3600 * 1000);
    expect(verifyPublicId(ctx.store, passport.id, stale).outcome).toBe("stale");
    const expired = new Date(NOW.getTime() + 31 * 24 * 3600 * 1000);
    expect(verifyPublicId(ctx.store, passport.id, expired).outcome).toBe("expired");
  });

  it("revoked passports are invalid", async () => {
    const ctx = demoCtx();
    const { passport } = await demoPipeline(ctx);
    ctx.store.passports.get(passport.id)!.revokedAt = NOW.toISOString();
    expect(verifyPublicId(ctx.store, passport.id, NOW).outcome).toBe("invalid");
  });
});
