import type { GitHubProfile } from "./types";

/** A profile with no data. Used by Docs to render the formula table from the real scoring code. */
export function emptyProfile(): GitHubProfile {
  return {
    username: "empty",
    githubId: null,
    createdAt: null,
    fetchedAt: new Date(0).toISOString(),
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
  };
}
