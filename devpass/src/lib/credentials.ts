/**
 * Credential catalog, eligibility (computed from data) and status derivation
 * (computed from evidence). Status "verified" can only come from a verified
 * proof record; in Live mode a simulated record can never produce it.
 */
import { accountAgeYears } from "./scoring";
import type {
  AppMode,
  Credential,
  CredentialDefinition,
  CredentialEligibility,
  CredentialId,
  CredentialStatus,
  GitHubProfile,
  ScoreBreakdown,
} from "./types";

export const CREDENTIALS: readonly CredentialDefinition[] = [
  {
    id: "account_age",
    name: "Account Age",
    description: "Proves your GitHub account has existed for a minimum number of years.",
    rule: "Account age in years >= threshold",
    unit: "years",
    evidenceSource: "GitHub REST /users/{login} created_at, attested via Primus zkTLS",
    levels: [
      { level: 1, label: "1+ year", threshold: 1 },
      { level: 2, label: "3+ years", threshold: 3 },
      { level: 3, label: "5+ years", threshold: 5 },
    ],
  },
  {
    id: "contribution",
    name: "Contribution",
    description: "Proves a total of commits, pull requests and issues without revealing repos.",
    rule: "commits + pull requests + issues >= threshold",
    unit: "contributions",
    evidenceSource: "GitHub search and GraphQL totals for the attested account",
    levels: [
      { level: 1, label: "100+ contributions", threshold: 100 },
      { level: 2, label: "500+ contributions", threshold: 500 },
      { level: 3, label: "1000+ contributions", threshold: 1000 },
    ],
  },
  {
    id: "active_developer",
    name: "Active Developer",
    description: "Proves recent activity: contributions during the last 3 calendar months.",
    rule: "contributions in the last 3 calendar months >= threshold",
    unit: "contributions / 3 mo",
    evidenceSource: "GitHub GraphQL contribution calendar (needs GITHUB_TOKEN in Live mode)",
    levels: [
      { level: 1, label: "10+ in 3 months", threshold: 10 },
      { level: 2, label: "50+ in 3 months", threshold: 50 },
      { level: 3, label: "150+ in 3 months", threshold: 150 },
    ],
  },
  {
    id: "language_specialist",
    name: "Language Specialist",
    description: "Proves the share of your language-tagged repos written in one primary language.",
    rule: "primary language share of owned repos (%) >= threshold, with at least 5 language-tagged repos",
    unit: "% of repos",
    evidenceSource: "GitHub REST /users/{login}/repos primary language field",
    levels: [
      { level: 1, label: "40%+ in one language", threshold: 40 },
      { level: 2, label: "60%+ in one language", threshold: 60 },
      { level: 3, label: "80%+ in one language", threshold: 80 },
    ],
  },
  {
    id: "oss_contributor",
    name: "OSS Contributor",
    description: "Proves merged pull requests into public repositories you do not own.",
    rule: "distinct external public repos with a merged PR >= threshold",
    unit: "external repos",
    evidenceSource: "GitHub search: is:pr is:merged author:{login} -user:{login}",
    levels: [
      { level: 1, label: "1+ external repo", threshold: 1 },
      { level: 2, label: "5+ external repos", threshold: 5 },
      { level: 3, label: "15+ external repos", threshold: 15 },
    ],
  },
  {
    id: "reputation_threshold",
    name: "Reputation Threshold",
    description: "Proves your overall reputation score is above a bar, not the exact score.",
    rule: "Developer Reputation Score >= threshold",
    unit: "score",
    evidenceSource: "Computed privately by the DVC zkVM guest from the attested data",
    levels: [
      { level: 1, label: "Score 400+", threshold: 400 },
      { level: 2, label: "Score 600+", threshold: 600 },
      { level: 3, label: "Score 800+", threshold: 800 },
    ],
  },
] as const;

export function getDefinition(id: CredentialId): CredentialDefinition {
  const def = CREDENTIALS.find((c) => c.id === id);
  if (!def) throw new Error(`Unknown credential: ${id}`);
  return def;
}

interface Metric {
  value: number | null;
  note?: string;
}

function metricFor(id: CredentialId, p: GitHubProfile, score: ScoreBreakdown, now: Date): Metric {
  switch (id) {
    case "account_age": {
      const y = accountAgeYears(p.createdAt, now);
      return { value: y };
    }
    case "contribution": {
      const parts = [p.contributions.commits, p.contributions.pullRequests, p.contributions.issues];
      const present = parts.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
      if (present.length === 0) return { value: null };
      const sum = present.reduce((a, b) => a + Math.max(0, b), 0);
      return {
        value: sum,
        note: present.length < 3 ? "Partial data: only some contribution types were available." : undefined,
      };
    }
    case "active_developer": {
      const m = p.activity.monthly;
      if (!m || m.length < 3) return { value: null };
      return { value: m.slice(-3).reduce((a, b) => a + (Number.isFinite(b) ? Math.max(0, b) : 0), 0) };
    }
    case "language_specialist": {
      const langs = p.languages;
      if (!langs) return { value: null };
      const total = langs.reduce((a, l) => a + Math.max(0, l.repos), 0);
      if (total < 5) return { value: 0, note: "Needs at least 5 language-tagged repos." };
      const top = Math.max(...langs.map((l) => l.repos));
      return { value: Math.round((top / total) * 1000) / 10 };
    }
    case "oss_contributor":
      return { value: p.oss.externalReposContributed };
    case "reputation_threshold":
      return { value: score.total };
  }
}

export function evaluateEligibility(
  profile: GitHubProfile,
  score: ScoreBreakdown,
  now: Date,
): CredentialEligibility[] {
  return CREDENTIALS.map((def) => {
    const m = metricFor(def.id, profile, score, now);
    let achieved: 0 | 1 | 2 | 3 = 0;
    if (m.value !== null) {
      for (const l of def.levels) if (m.value >= l.threshold) achieved = l.level;
    }
    const next = achieved === 3 ? null : def.levels[achieved].threshold;
    return {
      id: def.id,
      value: m.value,
      achievedLevel: achieved,
      nextThreshold: next,
      insufficientData: m.value === null,
      note: m.value === null ? "Insufficient data for this credential." : m.note,
    };
  });
}

export interface EvidenceRecord {
  verified: boolean;
  simulated: boolean;
  expiresAt: string;
}

export interface CredentialEvidence {
  mode: AppMode;
  attestation: EvidenceRecord | null;
  proof: (EvidenceRecord & { provenLevels: Partial<Record<CredentialId, number>> }) | null;
}

/** An evidence record only counts when its simulation flag matches the mode. */
function usable(rec: EvidenceRecord | null, mode: AppMode, now: Date): "ok" | "expired" | "none" {
  if (!rec || !rec.verified) return "none";
  if (mode === "live" && rec.simulated) return "none";
  if (mode === "demo" && !rec.simulated) return "none";
  return Date.parse(rec.expiresAt) > now.getTime() ? "ok" : "expired";
}

export function deriveCredentials(
  eligibility: CredentialEligibility[],
  evidence: CredentialEvidence,
  now: Date,
): Credential[] {
  const att = usable(evidence.attestation, evidence.mode, now);
  const prf = usable(evidence.proof, evidence.mode, now);
  const simulated = evidence.mode === "demo";

  return eligibility.map((e) => {
    const def = getDefinition(e.id);
    let status: CredentialStatus = "locked";
    let level: 0 | 1 | 2 | 3 = e.achievedLevel;
    let expiresAt: string | null = null;

    if (e.achievedLevel > 0) {
      status = "eligible";
      if (prf === "ok" && evidence.proof) {
        const proven = Math.min(3, Math.max(0, evidence.proof.provenLevels[e.id] ?? 0));
        if (proven > 0) {
          status = "verified";
          level = Math.min(e.achievedLevel, proven) as 1 | 2 | 3;
          expiresAt = evidence.proof.expiresAt;
        }
      }
      if (status === "eligible" && att === "ok" && evidence.attestation) {
        status = "attested";
        expiresAt = evidence.attestation.expiresAt;
      }
      if (status === "eligible" && (att === "expired" || prf === "expired")) {
        status = "expired";
        expiresAt = (prf === "expired" ? evidence.proof?.expiresAt : evidence.attestation?.expiresAt) ?? null;
      }
    }

    return {
      id: e.id,
      name: def.name,
      status,
      level,
      levelLabel: level > 0 ? def.levels[level - 1].label : null,
      value: e.value,
      simulated: simulated && (status === "attested" || status === "verified"),
      expiresAt,
      note: e.note,
    };
  });
}
