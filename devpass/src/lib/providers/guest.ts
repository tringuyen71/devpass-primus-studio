/**
 * Reference implementation of the zkVM guest program logic.
 *
 * In production this logic is written in Rust, compiled to an ELF, uploaded to
 * the DVC service and executed inside a zkVM (see primus-labs/DVC-Demo). Inputs
 * (the attested GitHub data) stay private; only `ProofPublicOutputs` are
 * committed. This TypeScript version serves two purposes:
 *   1. Demo mode runs it in-process and labels the result SIMULATED.
 *   2. Live mode uses it server-side to RECOMPUTE what the guest should have
 *      committed, and rejects any proof whose public outputs differ.
 */
import { deriveCredentialsLevels } from "./guest-levels";
import { computeScore } from "../scoring";
import type { GitHubProfile, ProofPublicOutputs } from "../types";

export function runGuest(profile: GitHubProfile, now: Date, attestationHash: string, nonce: string): ProofPublicOutputs {
  const score = computeScore(profile, now);
  return {
    subject: profile.username.toLowerCase(),
    githubId: profile.githubId,
    score: score.total,
    tier: score.tier.id,
    credentials: deriveCredentialsLevels(profile, score, now),
    attestationHash,
    nonce,
  };
}
