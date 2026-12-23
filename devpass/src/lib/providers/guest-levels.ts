import { evaluateEligibility } from "../credentials";
import type { CredentialId, GitHubProfile, ScoreBreakdown } from "../types";

export function deriveCredentialsLevels(
  profile: GitHubProfile,
  score: ScoreBreakdown,
  now: Date,
): { id: CredentialId; level: number }[] {
  return evaluateEligibility(profile, score, now).map((e) => ({ id: e.id, level: e.achievedLevel }));
}
