/**
 * Deterministic SEEDED SAMPLE GitHub data for Demo mode. Nothing here is real.
 * Every profile produced by this module has source "demo-seed".
 */
import type { GitHubProfile } from "./types";

export const DEMO_DEFAULT_USERNAME = "octo-demo";

/** FNV-1a 32-bit string hash. */
export function hashSeed(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32 PRNG: deterministic float in [0,1) per call. */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LANGS = ["TypeScript", "Rust", "Solidity", "Python", "Go", "JavaScript", "C++", "Kotlin", "Swift", "Ruby"];

const DEMO_NOTE = "DEMO: seeded sample data. Not fetched from GitHub and not about a real account.";

export function seededProfile(username: string, now: Date): GitHubProfile {
  const key = username.toLowerCase();
  const rng = seededRng(hashSeed(key));
  const int = (lo: number, hi: number) => Math.floor(lo + rng() * (hi - lo + 1));

  const isShowcase = key === DEMO_DEFAULT_USERNAME;
  const createdYear = isShowcase ? 2016 : int(2012, 2025);
  const createdAt = `${createdYear}-${String(int(1, 12)).padStart(2, "0")}-${String(int(1, 28)).padStart(2, "0")}T09:00:00.000Z`;

  const intensity = isShowcase ? 0.3 : rng();
  const monthly = Array.from({ length: 12 }, () => {
    if (!isShowcase && rng() < 0.18 * (1 - intensity)) return 0;
    return Math.round((10 + rng() * 140) * (0.3 + intensity));
  });

  const primary = LANGS[int(0, LANGS.length - 1)];
  const repoCount = isShowcase ? 42 : int(3, 70);
  const counts = new Map<string, number>();
  for (let i = 0; i < Math.round(repoCount * 0.85); i++) {
    const lang = rng() < 0.45 + intensity * 0.2 ? primary : LANGS[int(0, LANGS.length - 1)];
    counts.set(lang, (counts.get(lang) ?? 0) + 1);
  }

  const commits = isShowcase ? 420 : Math.round(150 + intensity * 4200 + rng() * 500);
  return {
    username,
    githubId: 1_000_000 + (hashSeed(key) % 90_000_000),
    createdAt,
    fetchedAt: now.toISOString(),
    source: "demo-seed",
    publicRepos: repoCount,
    followers: Math.round(intensity * 900),
    totalStars: Math.round(Math.pow(intensity, 2) * 1800 + rng() * 40),
    totalForks: Math.round(Math.pow(intensity, 2) * 320 + rng() * 10),
    contributions: {
      commits,
      pullRequests: Math.round(commits * (0.04 + rng() * 0.08)),
      issues: Math.round(commits * (0.01 + rng() * 0.04)),
    },
    oss: { externalReposContributed: isShowcase ? 3 : Math.round(intensity * 18) },
    languages: [...counts.entries()].map(([name, repos]) => ({ name, repos })).sort((a, b) => b.repos - a.repos),
    activity: {
      monthly,
      lastActiveAt: new Date(now.getTime() - int(0, 9) * 86_400_000).toISOString(),
    },
    notes: [DEMO_NOTE],
  };
}
