/**
 * DemoProvider: deterministic, seeded and SIMULATED. Everything it returns is
 * watermarked by id prefixes (sim_ / demo_) and `simulated: true` upstream.
 * Nothing here contacts GitHub or Primus.
 */
import { canonicalJson, sha256Hex } from "../crypto";
import { seededProfile } from "../demo-data";
import { buildAdditionParams, expectedRecipient, simulatedSignature, DEMO_SIM_SALT } from "../primus/attestation";
import type { PrimusAttestation } from "../types";
import type { DvcPollResult, PrimusProvider, ProofVerifyResult } from "./types";

export const DEMO_PROGRAM_ID = "sim_program_devpass_score_v1";

export const demoProvider: PrimusProvider = {
  mode: "demo",

  async getGitHubProfile(username, now) {
    return seededProfile(username, now);
  },

  async requestAttestation({ challenge, username, profile, now }) {
    const body: Omit<PrimusAttestation, "signatures"> = {
      recipient: expectedRecipient(challenge.id, username),
      request: {
        url: `https://api.github.com/users/${username}`,
        header: JSON.stringify({ Accept: "application/vnd.github+json" }),
        method: "GET",
        body: "",
      },
      reponseResolve: [
        { keyName: "login", parseType: "json", parsePath: "$.login" },
        { keyName: "id", parseType: "json", parsePath: "$.id" },
        { keyName: "created_at", parseType: "json", parsePath: "$.created_at" },
      ],
      data: JSON.stringify({ login: profile.username, id: profile.githubId, created_at: profile.createdAt }),
      attConditions: "[]",
      timestamp: now.getTime(),
      additionParams: buildAdditionParams(challenge.nonce, challenge.id),
      attestors: [{ attestorAddr: "SIMULATED", url: "demo://no-network" }],
    };
    return {
      attestation: { ...body, signatures: [simulatedSignature(body)] },
      signedRequest: null,
      appId: null,
      instructions: "DEMO: a simulated attestation was generated locally. No zkTLS session took place.",
    };
  },

  async runBackendAttestation() {
    throw new Error("Demo mode never runs a real zkTLS session.");
  },

  async submitDvcTask() {
    return { taskId: `sim_task_${sha256Hex(String(Math.random())).slice(0, 16)}`, status: "simulated", programId: DEMO_PROGRAM_ID };
  },

  async pollDvcTask({ attestation, profile }): Promise<DvcPollResult> {
    // The guest runs in the service layer for Demo; the fixture is a digest-bearing placeholder.
    const digest = `sim_proof_${sha256Hex(`${canonicalJson({ a: attestation.signatures[0], u: profile.username })}|${DEMO_SIM_SALT}`)}`;
    return { status: "simulated", proofFixture: JSON.stringify({ simulated: true, digest }), resultText: "SIMULATED", error: null };
  },

  async verifyProof({ proofFixture }): Promise<ProofVerifyResult> {
    try {
      const p = JSON.parse(proofFixture) as { simulated?: boolean; digest?: string };
      const ok = p.simulated === true && typeof p.digest === "string" && p.digest.startsWith("sim_proof_");
      return {
        valid: ok,
        publicOutputs: null,
        detail: ok ? "Simulated proof digest well-formed. NOT a zero-knowledge proof." : "Malformed simulated proof.",
      };
    } catch {
      return { valid: false, publicOutputs: null, detail: "Malformed simulated proof." };
    }
  },
};
