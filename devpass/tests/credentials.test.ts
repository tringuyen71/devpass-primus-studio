import { describe, expect, it } from "vitest";
import { CREDENTIALS, deriveCredentials, evaluateEligibility } from "@/lib/credentials";
import { seededProfile, DEMO_DEFAULT_USERNAME } from "@/lib/demo-data";
import { computeScore } from "@/lib/scoring";
import type { CredentialId, GitHubProfile } from "@/lib/types";
import { NOW } from "./helpers";

const base = (over: Partial<GitHubProfile> = {}): GitHubProfile => ({
  ...seededProfile("x", NOW),
  ...over,
});

const elig = (p: GitHubProfile) => {
  const s = computeScore(p, NOW);
  return Object.fromEntries(evaluateEligibility(p, s, NOW).map((e) => [e.id, e]));
};

describe("eligibility", () => {
  it("has the six required credentials with three levels each", () => {
    expect(CREDENTIALS.map((c) => c.id)).toEqual([
      "account_age", "contribution", "active_developer", "language_specialist", "oss_contributor", "reputation_threshold",
    ]);
    for (const c of CREDENTIALS) expect(c.levels.map((l) => l.level)).toEqual([1, 2, 3]);
  });

  it("account age thresholds at exactly 1, 3 and 5 years", () => {
    expect(elig(base({ createdAt: "2025-12-24T00:00:00Z" })).account_age.achievedLevel).toBe(0);
    expect(elig(base({ createdAt: "2025-12-23T12:00:00Z" })).account_age.achievedLevel).toBe(1);
    expect(elig(base({ createdAt: "2023-12-23T12:00:00Z" })).account_age.achievedLevel).toBe(2);
    expect(elig(base({ createdAt: "2021-12-23T12:00:00Z" })).account_age.achievedLevel).toBe(3);
  });

  it("contribution sums commits, PRs and issues", () => {
    const e = elig(base({ contributions: { commits: 90, pullRequests: 5, issues: 5 } }));
    expect(e.contribution.value).toBe(100);
    expect(e.contribution.achievedLevel).toBe(1);
    expect(elig(base({ contributions: { commits: 99, pullRequests: 0, issues: 0 } })).contribution.achievedLevel).toBe(0);
  });

  it("missing data yields null value, level 0 and an insufficient flag", () => {
    const e = elig(base({ contributions: { commits: null, pullRequests: null, issues: null }, createdAt: null, activity: { monthly: null, lastActiveAt: null }, languages: null }));
    for (const id of ["contribution", "account_age", "active_developer", "language_specialist"] as CredentialId[]) {
      expect(e[id].value).toBeNull();
      expect(e[id].achievedLevel).toBe(0);
      expect(e[id].insufficientData).toBe(true);
    }
  });

  it("language specialist needs 5 language-tagged repos", () => {
    const few = elig(base({ languages: [{ name: "Rust", repos: 4 }] }));
    expect(few.language_specialist.achievedLevel).toBe(0);
    const many = elig(base({ languages: [{ name: "Rust", repos: 8 }, { name: "Go", repos: 2 }] }));
    expect(many.language_specialist.value).toBe(80);
    expect(many.language_specialist.achievedLevel).toBe(3);
  });

  it("reputation threshold follows the computed score", () => {
    const p = seededProfile(DEMO_DEFAULT_USERNAME, NOW);
    const s = computeScore(p, NOW);
    const e = evaluateEligibility(p, s, NOW).find((x) => x.id === "reputation_threshold");
    expect(e?.value).toBe(s.total);
  });
});

describe("status derivation", () => {
  const p = seededProfile(DEMO_DEFAULT_USERNAME, NOW);
  const e = evaluateEligibility(p, computeScore(p, NOW), NOW);
  const future = new Date(NOW.getTime() + 86_400_000).toISOString();
  const past = new Date(NOW.getTime() - 1000).toISOString();
  const levels = Object.fromEntries(e.map((x) => [x.id, x.achievedLevel])) as Record<CredentialId, number>;

  it("is locked at level 0 and eligible with no evidence", () => {
    const out = deriveCredentials(e, { mode: "live", attestation: null, proof: null }, NOW);
    for (const c of out) expect(c.status).toBe(c.level > 0 ? "eligible" : "locked");
  });

  it("is attested with a verified attestation but no proof", () => {
    const out = deriveCredentials(e, { mode: "demo", attestation: { verified: true, simulated: true, expiresAt: future }, proof: null }, NOW);
    expect(out.filter((c) => c.level > 0).every((c) => c.status === "attested" && c.simulated)).toBe(true);
  });

  it("is verified with a verified proof, labelled simulated in Demo", () => {
    const out = deriveCredentials(
      e,
      { mode: "demo", attestation: { verified: true, simulated: true, expiresAt: future }, proof: { verified: true, simulated: true, expiresAt: future, provenLevels: levels } },
      NOW,
    );
    expect(out.some((c) => c.status === "verified")).toBe(true);
    expect(out.filter((c) => c.status === "verified").every((c) => c.simulated)).toBe(true);
  });

  it("LIVE mode can never be verified by simulated evidence", () => {
    const out = deriveCredentials(
      e,
      { mode: "live", attestation: { verified: true, simulated: true, expiresAt: future }, proof: { verified: true, simulated: true, expiresAt: future, provenLevels: levels } },
      NOW,
    );
    expect(out.some((c) => c.status === "verified" || c.status === "attested")).toBe(false);
  });

  it("LIVE mode without any evidence never reports verified", () => {
    const out = deriveCredentials(e, { mode: "live", attestation: null, proof: null }, NOW);
    expect(out.every((c) => c.status !== "verified")).toBe(true);
  });

  it("is expired when the evidence has lapsed", () => {
    const out = deriveCredentials(
      e,
      { mode: "live", attestation: { verified: true, simulated: false, expiresAt: past }, proof: { verified: true, simulated: false, expiresAt: past, provenLevels: levels } },
      NOW,
    );
    expect(out.filter((c) => c.level > 0).every((c) => c.status === "expired")).toBe(true);
  });

  it("caps the credential level at the proven level", () => {
    const proven = { ...levels, account_age: 1 };
    const out = deriveCredentials(
      e,
      { mode: "live", attestation: { verified: true, simulated: false, expiresAt: future }, proof: { verified: true, simulated: false, expiresAt: future, provenLevels: proven } },
      NOW,
    );
    const age = out.find((c) => c.id === "account_age");
    expect(age?.level).toBeLessThanOrEqual(1);
  });
});
