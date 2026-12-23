/**
 * GitHub Developer Reputation Score (0 to 1000).
 *
 * Pure and deterministic: same profile + same `now` => same result. No I/O, no
 * randomness, no clock reads (the caller passes `now`).
 *
 * Categories and maxima
 *   Longevity    150  account age
 *   Activity     300  commits (150) + pull requests (90) + issues (60)
 *   Open Source  200  public repos (40) + stars (70) + forks (40) + external contributions (50)
 *   Language     150  distinct languages (60) + depth in top language (90)
 *   Consistency  200  active months in last 12 (120) + longest monthly streak (80)
 *
 * Missing data (null / NaN / not finite) counts as 0 and is reported in
 * `insufficientData`. Present values are clamped to >= 0 and to the cap.
 */
import type {
  GitHubProfile,
  ScoreBreakdown,
  ScoreCategory,
  ScoreComponent,
  Tier,
  TierId,
} from "./types";

export const TIERS: readonly Tier[] = [
  { id: "explorer", label: "Explorer", min: 0, max: 199 },
  { id: "builder", label: "Builder", min: 200, max: 399 },
  { id: "contributor", label: "Contributor", min: 400, max: 599 },
  { id: "advanced", label: "Advanced", min: 600, max: 799 },
  { id: "expert", label: "Expert", min: 800, max: 899 },
  { id: "elite", label: "Elite", min: 900, max: 1000 },
] as const;

export function tierForScore(score: number): Tier {
  const s = Number.isFinite(score) ? Math.min(1000, Math.max(0, Math.floor(score))) : 0;
  return TIERS.find((t) => s >= t.min && s <= t.max) ?? TIERS[0];
}

export function tierById(id: TierId): Tier {
  return TIERS.find((t) => t.id === id) ?? TIERS[0];
}

/** Returns a finite, non-negative number or null when the input is missing. */
export function normalize(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, value);
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** log10(1+n) / log10(1+cap), clamped to [0,1]. */
export const logRatio = (n: number, cap: number) => clamp01(Math.log10(1 + n) / Math.log10(1 + cap));
export const linRatio = (n: number, cap: number) => clamp01(n / cap);

interface ComponentSpec {
  id: string;
  label: string;
  max: number;
  input: number | null;
  inputLabel: string;
  formula: string;
  ratio: (n: number) => number;
  missingNote: string;
}

function component(spec: ComponentSpec): ScoreComponent {
  const insufficient = spec.input === null;
  const score = insufficient ? 0 : Math.round(spec.max * spec.ratio(spec.input as number));
  return {
    id: spec.id,
    label: spec.label,
    score,
    max: spec.max,
    input: spec.input,
    inputLabel: spec.inputLabel,
    formula: spec.formula,
    insufficient,
    note: insufficient ? `Insufficient data: ${spec.missingNote}. Counted as 0.` : undefined,
  };
}

function category(
  id: ScoreCategory["id"],
  label: string,
  components: ScoreComponent[],
): ScoreCategory {
  return {
    id,
    label,
    components,
    score: components.reduce((a, c) => a + c.score, 0),
    max: components.reduce((a, c) => a + c.max, 0),
  };
}

/** Longest run of consecutive months with at least one contribution. */
export function longestStreak(monthly: number[]): number {
  let best = 0;
  let run = 0;
  for (const m of monthly) {
    if (Number.isFinite(m) && m > 0) {
      run += 1;
      best = Math.max(best, run);
    } else run = 0;
  }
  return best;
}

/**
 * Account age in calendar years with a fractional part, e.g. 2.5. An account
 * created exactly N years ago has age N, so ">= 1 year" works on anniversaries.
 */
export function accountAgeYears(createdAt: string | null, now: Date): number | null {
  if (!createdAt) return null;
  const t = Date.parse(createdAt);
  if (!Number.isFinite(t)) return null;
  const c = new Date(t);
  if (c.getTime() >= now.getTime()) return 0;
  const at = (years: number) =>
    Date.UTC(c.getUTCFullYear() + years, c.getUTCMonth(), c.getUTCDate(), c.getUTCHours(), c.getUTCMinutes(), c.getUTCSeconds());
  let years = now.getUTCFullYear() - c.getUTCFullYear();
  if (at(years) > now.getTime()) years -= 1;
  const start = at(years);
  const end = at(years + 1);
  return years + (now.getTime() - start) / (end - start);
}

export function computeScore(profile: GitHubProfile, now: Date): ScoreBreakdown {
  const age = accountAgeYears(profile.createdAt, now);

  const monthly = profile.activity.monthly;
  const monthlyValid = Array.isArray(monthly) && monthly.length > 0 ? monthly.slice(-12) : null;
  const activeMonths = monthlyValid ? monthlyValid.filter((m) => Number.isFinite(m) && m > 0).length : null;
  const streak = monthlyValid ? longestStreak(monthlyValid) : null;

  const langs = profile.languages;
  const distinct = langs ? langs.filter((l) => l.repos > 0).length : null;
  const topRepos = langs ? Math.max(0, ...langs.map((l) => (Number.isFinite(l.repos) ? l.repos : 0))) : null;

  const longevity = category("longevity", "Longevity", [
    component({
      id: "account_age",
      label: "Account age",
      max: 150,
      input: age === null ? null : Math.round(age * 100) / 100,
      inputLabel: "years since account creation",
      formula: "150 x min(1, years / 8)",
      ratio: (n) => linRatio(n, 8),
      missingNote: "account creation date unavailable",
    }),
  ]);

  const activity = category("activity", "Activity", [
    component({
      id: "commits",
      label: "Commits",
      max: 150,
      input: normalize(profile.contributions.commits),
      inputLabel: "total commits",
      formula: "150 x min(1, log10(1+n) / log10(1+3000))",
      ratio: (n) => logRatio(n, 3000),
      missingNote: "commit total unavailable",
    }),
    component({
      id: "pull_requests",
      label: "Pull requests",
      max: 90,
      input: normalize(profile.contributions.pullRequests),
      inputLabel: "pull requests authored",
      formula: "90 x min(1, log10(1+n) / log10(1+300))",
      ratio: (n) => logRatio(n, 300),
      missingNote: "pull request total unavailable",
    }),
    component({
      id: "issues",
      label: "Issues",
      max: 60,
      input: normalize(profile.contributions.issues),
      inputLabel: "issues opened",
      formula: "60 x min(1, log10(1+n) / log10(1+200))",
      ratio: (n) => logRatio(n, 200),
      missingNote: "issue total unavailable",
    }),
  ]);

  const openSource = category("openSource", "Open Source", [
    component({
      id: "public_repos",
      label: "Public repositories",
      max: 40,
      input: normalize(profile.publicRepos),
      inputLabel: "public repos",
      formula: "40 x min(1, n / 30)",
      ratio: (n) => linRatio(n, 30),
      missingNote: "public repository count unavailable",
    }),
    component({
      id: "stars",
      label: "Stars earned",
      max: 70,
      input: normalize(profile.totalStars),
      inputLabel: "stars on owned repos",
      formula: "70 x min(1, log10(1+n) / log10(1+1000))",
      ratio: (n) => logRatio(n, 1000),
      missingNote: "star total unavailable",
    }),
    component({
      id: "forks",
      label: "Forks earned",
      max: 40,
      input: normalize(profile.totalForks),
      inputLabel: "forks of owned repos",
      formula: "40 x min(1, log10(1+n) / log10(1+200))",
      ratio: (n) => logRatio(n, 200),
      missingNote: "fork total unavailable",
    }),
    component({
      id: "oss_contributions",
      label: "External contributions",
      max: 50,
      input: normalize(profile.oss.externalReposContributed),
      inputLabel: "external repos with a merged PR",
      formula: "50 x min(1, n / 10)",
      ratio: (n) => linRatio(n, 10),
      missingNote: "external contribution count unavailable",
    }),
  ]);

  const language = category("language", "Language", [
    component({
      id: "language_diversity",
      label: "Language diversity",
      max: 60,
      input: distinct,
      inputLabel: "distinct primary languages",
      formula: "60 x min(1, n / 8)",
      ratio: (n) => linRatio(n, 8),
      missingNote: "repository language data unavailable",
    }),
    component({
      id: "language_depth",
      label: "Depth in top language",
      max: 90,
      input: topRepos,
      inputLabel: "repos in most used language",
      formula: "90 x min(1, n / 12)",
      ratio: (n) => linRatio(n, 12),
      missingNote: "repository language data unavailable",
    }),
  ]);

  const consistency = category("consistency", "Consistency", [
    component({
      id: "active_months",
      label: "Active months",
      max: 120,
      input: activeMonths,
      inputLabel: "active months of last 12",
      formula: "120 x min(1, n / 12)",
      ratio: (n) => linRatio(n, 12),
      missingNote: "monthly contribution history unavailable",
    }),
    component({
      id: "streak",
      label: "Longest monthly streak",
      max: 80,
      input: streak,
      inputLabel: "consecutive active months",
      formula: "80 x min(1, n / 12)",
      ratio: (n) => linRatio(n, 12),
      missingNote: "monthly contribution history unavailable",
    }),
  ]);

  const categories = [longevity, activity, openSource, language, consistency];
  const total = Math.min(1000, Math.max(0, categories.reduce((a, c) => a + c.score, 0)));
  const insufficientData = categories.flatMap((c) =>
    c.components.filter((x) => x.insufficient).map((x) => `${c.label} / ${x.label}: ${x.note ?? "missing"}`),
  );

  return {
    total,
    max: 1000,
    tier: tierForScore(total),
    categories,
    insufficientData,
    computedAt: now.toISOString(),
  };
}
