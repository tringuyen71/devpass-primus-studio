import { describe, expect, it } from "vitest";
import { seededProfile } from "@/lib/demo-data";
import { TIERS, computeScore, longestStreak, tierForScore } from "@/lib/scoring";
import type { GitHubProfile } from "@/lib/types";
import { NOW } from "./helpers";

const empty = (): GitHubProfile => ({
  username: "empty",
  githubId: null,
  createdAt: null,
  fetchedAt: NOW.toISOString(),
  source: "github-api",
  publicRepos: null,
  followers: null,
  totalStars: null,
  totalForks: null,
  contributions: { commits: null, pullRequests: null, issues: null },
  oss: { externalReposContributed: null },
  languages: null,
  activity: { monthly: null, lastActiveAt: null },
  notes: [],
});

const maxed = (): GitHubProfile => ({
  ...empty(),
  createdAt: "2000-01-01T00:00:00Z",
  publicRepos: 500,
  totalStars: 1_000_000,
  totalForks: 100_000,
  contributions: { commits: 1_000_000, pullRequests: 100_000, issues: 100_000 },
  oss: { externalReposContributed: 500 },
  languages: Array.from({ length: 12 }, (_, i) => ({ name: `L${i}`, repos: i === 0 ? 40 : 3 })),
  activity: { monthly: Array(12).fill(50), lastActiveAt: NOW.toISOString() },
});

describe("computeScore", () => {
  it("is 0 for a profile with no data and lists every insufficient input", () => {
    const s = computeScore(empty(), NOW);
    expect(s.total).toBe(0);
    expect(s.tier.id).toBe("explorer");
    expect(s.insufficientData.length).toBe(12);
    expect(s.insufficientData[0]).toContain("Insufficient data");
    expect(s.categories.flatMap((c) => c.components).every((c) => c.insufficient && c.score === 0)).toBe(true);
  });

  it("is exactly 1000 for a maxed profile and never exceeds it", () => {
    const s = computeScore(maxed(), NOW);
    expect(s.total).toBe(1000);
    expect(s.tier.id).toBe("elite");
    expect(s.categories.map((c) => c.score)).toEqual([150, 300, 200, 150, 200]);
  });

  it("category maxima sum to 1000", () => {
    const s = computeScore(empty(), NOW);
    expect(s.categories.map((c) => c.max)).toEqual([150, 300, 200, 150, 200]);
    expect(s.categories.reduce((a, c) => a + c.max, 0)).toBe(1000);
  });

  it("total equals the sum of component scores", () => {
    const s = computeScore(seededProfile("anyone", NOW), NOW);
    const sum = s.categories.flatMap((c) => c.components).reduce((a, c) => a + c.score, 0);
    expect(s.total).toBe(sum);
  });

  it("is deterministic", () => {
    const p = seededProfile("same", NOW);
    expect(computeScore(p, NOW)).toEqual(computeScore(p, NOW));
  });

  it("clamps negatives and NaN rather than going negative", () => {
    const p = { ...maxed(), publicRepos: -5, totalStars: Number.NaN, contributions: { commits: -1, pullRequests: Infinity, issues: 0 } };
    const s = computeScore(p, NOW);
    expect(s.total).toBeGreaterThanOrEqual(0);
    const comps = Object.fromEntries(s.categories.flatMap((c) => c.components).map((c) => [c.id, c]));
    expect(comps.public_repos.score).toBe(0);
    expect(comps.public_repos.insufficient).toBe(false);
    expect(comps.stars.insufficient).toBe(true);
    expect(comps.pull_requests.insufficient).toBe(true);
  });

  it("treats a future account creation date as age 0", () => {
    const s = computeScore({ ...empty(), createdAt: "2030-01-01T00:00:00Z" }, NOW);
    expect(s.categories[0].components[0].score).toBe(0);
    expect(s.categories[0].components[0].insufficient).toBe(false);
  });

  it("scores account age linearly up to 8 years", () => {
    const four = computeScore({ ...empty(), createdAt: "2022-12-23T12:00:00Z" }, NOW);
    expect(four.categories[0].score).toBe(75);
  });

  it("counts streaks of consecutive active months", () => {
    expect(longestStreak([1, 1, 0, 1, 1, 1, 0])).toBe(3);
    expect(longestStreak([])).toBe(0);
  });
});

describe("tiers", () => {
  it.each([
    [0, "explorer"], [199, "explorer"], [200, "builder"], [399, "builder"], [400, "contributor"],
    [599, "contributor"], [600, "advanced"], [799, "advanced"], [800, "expert"], [899, "expert"],
    [900, "elite"], [1000, "elite"],
  ])("score %i is %s", (score, id) => {
    expect(tierForScore(score).id).toBe(id);
  });

  it("clamps out-of-range and non-finite scores", () => {
    expect(tierForScore(-50).id).toBe("explorer");
    expect(tierForScore(5000).id).toBe("elite");
    expect(tierForScore(Number.NaN).id).toBe("explorer");
  });

  it("tiers are contiguous and cover 0..1000", () => {
    expect(TIERS[0].min).toBe(0);
    expect(TIERS[TIERS.length - 1].max).toBe(1000);
    for (let i = 1; i < TIERS.length; i++) expect(TIERS[i].min).toBe(TIERS[i - 1].max + 1);
  });
});
