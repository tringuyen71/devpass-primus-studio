/**
 * Live GitHub data fetcher (server side). Never invents values: anything that
 * cannot be fetched stays null and is explained in `notes`.
 */
import type { GitHubProfile } from "../types";

export class GitHubError extends Error {
  readonly code: "not_found" | "rate_limited" | "upstream_error";
  constructor(code: GitHubError["code"], message: string) {
    super(message);
    this.name = "GitHubError";
    this.code = code;
  }
}

type FetchLike = typeof fetch;
interface Opts {
  token: string | null;
  fetchImpl?: FetchLike;
}

const API = "https://api.github.com";

function headers(token: string | null): HeadersInit {
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "devpass-app",
  };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function getJson<T>(f: FetchLike, url: string, token: string | null): Promise<T> {
  const res = await f(url, { headers: headers(token), signal: AbortSignal.timeout(12_000), cache: "no-store" });
  if (res.status === 404) throw new GitHubError("not_found", "GitHub user not found.");
  if (res.status === 403 || res.status === 429) throw new GitHubError("rate_limited", "GitHub rate limit reached.");
  if (!res.ok) throw new GitHubError("upstream_error", `GitHub responded ${res.status}.`);
  return (await res.json()) as T;
}

interface GhUser {
  login: string;
  id: number;
  created_at: string;
  public_repos: number;
  followers: number;
}
interface GhRepo {
  fork: boolean;
  stargazers_count: number;
  forks_count: number;
  language: string | null;
  pushed_at: string | null;
}
interface GhSearch {
  total_count: number;
  items?: { repository_url: string }[];
}

async function tryCount(f: FetchLike, q: string, token: string | null, kind: "issues" | "commits"): Promise<number | null> {
  try {
    const r = await getJson<GhSearch>(f, `${API}/search/${kind}?q=${encodeURIComponent(q)}&per_page=1`, token);
    return r.total_count;
  } catch {
    return null;
  }
}

export function bucketMonthly(days: { date: string; count: number }[], now: Date): number[] {
  const keys: string[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  const sums = new Map(keys.map((k) => [k, 0]));
  for (const d of days) {
    const k = d.date.slice(0, 7);
    if (sums.has(k)) sums.set(k, (sums.get(k) ?? 0) + Math.max(0, d.count));
  }
  return keys.map((k) => sums.get(k) ?? 0);
}

async function graphqlMonthly(f: FetchLike, username: string, token: string, now: Date): Promise<number[]> {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  const query = `query($login:String!,$from:DateTime!,$to:DateTime!){user(login:$login){contributionsCollection(from:$from,to:$to){contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}`;
  const res = await f(`${API}/graphql`, {
    method: "POST",
    headers: { ...headers(token), "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables: { login: username, from: from.toISOString(), to: now.toISOString() } }),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!res.ok) throw new GitHubError("upstream_error", `GraphQL responded ${res.status}.`);
  const body = (await res.json()) as {
    data?: { user?: { contributionsCollection: { contributionCalendar: { weeks: { contributionDays: { date: string; contributionCount: number }[] }[] } } } };
  };
  const weeks = body.data?.user?.contributionsCollection.contributionCalendar.weeks;
  if (!weeks) throw new GitHubError("upstream_error", "GraphQL returned no calendar.");
  const days = weeks.flatMap((w) => w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount })));
  return bucketMonthly(days, now);
}

export async function fetchGitHubProfile(username: string, now: Date, opts: Opts): Promise<GitHubProfile> {
  const f = opts.fetchImpl ?? fetch;
  const { token } = opts;
  const notes: string[] = [];

  const user = await getJson<GhUser>(f, `${API}/users/${encodeURIComponent(username)}`, token);

  // Repos (up to 300, public, owned)
  let repos: GhRepo[] | null = [];
  try {
    for (let page = 1; page <= 3; page++) {
      const batch = await getJson<GhRepo[]>(
        f,
        `${API}/users/${encodeURIComponent(username)}/repos?per_page=100&type=owner&page=${page}`,
        token,
      );
      repos.push(...batch);
      if (batch.length < 100) break;
    }
    if (repos.length >= 300) notes.push("Repository list capped at 300 repos.");
  } catch {
    repos = null;
    notes.push("Repository list unavailable: stars, forks and languages are insufficient data.");
  }

  const owned = repos?.filter((r) => !r.fork) ?? null;
  const langCounts = new Map<string, number>();
  for (const r of owned ?? []) if (r.language) langCounts.set(r.language, (langCounts.get(r.language) ?? 0) + 1);

  const q = encodeURIComponent(username);
  const [commits, prs, issues, merged] = await Promise.all([
    tryCount(f, `author:${username}`, token, "commits"),
    tryCount(f, `author:${username} type:pr`, token, "issues"),
    tryCount(f, `author:${username} type:issue`, token, "issues"),
    (async () => {
      try {
        const r = await getJson<GhSearch>(
          f,
          `${API}/search/issues?q=${encodeURIComponent(`author:${username} type:pr is:merged -user:${username} is:public`)}&per_page=100`,
          token,
        );
        const repoSet = new Set((r.items ?? []).map((i) => i.repository_url));
        if (r.total_count > 100) notes.push("External contribution count covers the 100 most recent merged PRs (lower bound).");
        return repoSet.size;
      } catch {
        return null;
      }
    })(),
  ]);
  void q;
  if (commits === null || prs === null || issues === null) {
    notes.push("Some contribution totals could not be fetched (GitHub search is rate limited without a token).");
  }

  let monthly: number[] | null = null;
  if (token) {
    try {
      monthly = await graphqlMonthly(f, username, token, now);
    } catch {
      notes.push("Contribution calendar could not be fetched.");
    }
  } else {
    notes.push("No GITHUB_TOKEN configured: monthly activity is insufficient data.");
  }

  const lastActive = (repos ?? [])
    .map((r) => r.pushed_at)
    .filter((x): x is string => !!x)
    .sort()
    .pop() ?? null;

  return {
    username: user.login,
    githubId: user.id,
    createdAt: user.created_at,
    fetchedAt: now.toISOString(),
    source: "github-api",
    publicRepos: user.public_repos,
    followers: user.followers,
    totalStars: owned ? owned.reduce((a, r) => a + r.stargazers_count, 0) : null,
    totalForks: owned ? owned.reduce((a, r) => a + r.forks_count, 0) : null,
    contributions: { commits, pullRequests: prs, issues },
    oss: { externalReposContributed: merged },
    languages: owned ? [...langCounts.entries()].map(([name, n]) => ({ name, repos: n })).sort((a, b) => b.repos - a.repos) : null,
    activity: { monthly, lastActiveAt: lastActive },
    notes,
  };
}
