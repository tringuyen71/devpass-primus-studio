/**
 * Security primitives: input sanitising, rate limiting, challenges (nonce +
 * issued-at + expiry + single use), CSRF guard and audit logging.
 */
import { LIMITS } from "./config";
import { newId, randomHex } from "./crypto";
import { AUDIT_CAP, getStore, type Store } from "./store";
import type { AppMode, AuditEntry, Challenge } from "./types";

import { USERNAME_RE } from "./username";

export const ID_RE = /^[A-Za-z0-9_-]{8,96}$/;

export class SecurityError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "SecurityError";
    this.code = code;
    this.status = status;
  }
}

export function sanitizeUsername(input: unknown): string {
  if (typeof input !== "string") throw new SecurityError("invalid_username", "Username must be a string.");
  const v = input.trim().replace(/^@/, "");
  if (!USERNAME_RE.test(v)) {
    throw new SecurityError("invalid_username", "Username must be a valid GitHub login (letters, digits, single hyphens, max 39).");
  }
  return v;
}

export function sanitizeId(input: unknown): string {
  if (typeof input !== "string") throw new SecurityError("invalid_id", "ID must be a string.");
  const v = input.trim();
  if (!ID_RE.test(v)) throw new SecurityError("invalid_id", "ID has an invalid format.");
  return v;
}

/* ------------------------------------------------------------ Rate limit */

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number,
  store: Store = getStore(),
): { ok: boolean; retryAfterSec: number } {
  const bucket = store.rate.get(key);
  if (!bucket || bucket.resetAt <= nowMs) {
    store.rate.set(key, { count: 1, resetAt: nowMs + windowMs });
    if (store.rate.size > 5000) {
      for (const [k, b] of store.rate) if (b.resetAt <= nowMs) store.rate.delete(k);
    }
    return { ok: true, retryAfterSec: 0 };
  }
  bucket.count += 1;
  if (bucket.count > limit) return { ok: false, retryAfterSec: Math.ceil((bucket.resetAt - nowMs) / 1000) };
  return { ok: true, retryAfterSec: 0 };
}

/* ------------------------------------------------------------ Challenges */

export function issueChallenge(mode: AppMode, username: string, now: Date, store: Store = getStore()): Challenge {
  const c: Challenge = {
    id: newId("chal", mode),
    mode,
    username,
    nonce: randomHex(16),
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + LIMITS.challengeTtlMs).toISOString(),
    usedAt: null,
  };
  store.challenges.set(c.id, c);
  return c;
}

/**
 * Validates a challenge without consuming it. Throws for unknown, expired,
 * already used or mismatching challenges.
 */
export function checkChallenge(
  challengeId: string,
  mode: AppMode,
  username: string,
  now: Date,
  store: Store = getStore(),
): Challenge {
  const c = store.challenges.get(challengeId);
  if (!c) throw new SecurityError("challenge_not_found", "Unknown challenge.", 404);
  if (c.mode !== mode) throw new SecurityError("mode_mismatch", "Challenge was issued for a different mode.", 409);
  if (c.username.toLowerCase() !== username.toLowerCase()) {
    throw new SecurityError("subject_mismatch", "Challenge was issued for a different GitHub account.", 409);
  }
  if (c.usedAt) throw new SecurityError("challenge_replayed", "Challenge already used. Request a new one.", 409);
  if (Date.parse(c.expiresAt) <= now.getTime()) {
    throw new SecurityError("challenge_expired", "Challenge expired. Request a new one.", 410);
  }
  return c;
}

/** Atomically marks a challenge used. Throws if it was already used. */
export function consumeChallenge(challengeId: string, now: Date, store: Store = getStore()): void {
  const c = store.challenges.get(challengeId);
  if (!c) throw new SecurityError("challenge_not_found", "Unknown challenge.", 404);
  if (c.usedAt) throw new SecurityError("challenge_replayed", "Challenge already used. Request a new one.", 409);
  c.usedAt = now.toISOString();
}

/* ------------------------------------------------------------- Audit log */

export function audit(
  entry: Omit<AuditEntry, "id" | "at"> & { at?: Date },
  store: Store = getStore(),
): void {
  const { at, ...rest } = entry;
  store.audit.push({ id: newId("audit", entry.mode), at: (at ?? new Date()).toISOString(), ...rest });
  if (store.audit.length > AUDIT_CAP) store.audit.splice(0, store.audit.length - AUDIT_CAP);
}

/* ------------------------------------------------------------------ CSRF */

/**
 * CSRF / cross-origin guard for state-changing requests.
 *  1. Content-Type must be application/json (not sendable by plain HTML forms).
 *  2. A custom `x-devpass-csrf: 1` header is required. Browsers cannot attach
 *     it cross-origin without a CORS preflight, and DevPass answers no CORS.
 *  3. When an Origin header exists, its host must equal the request Host.
 */
export function guardMutation(headers: Headers): void {
  const ct = headers.get("content-type") ?? "";
  if (!ct.toLowerCase().startsWith("application/json")) {
    throw new SecurityError("unsupported_media_type", "Content-Type must be application/json.", 415);
  }
  if (headers.get("x-devpass-csrf") !== "1") {
    throw new SecurityError("csrf_rejected", "Missing x-devpass-csrf header.", 403);
  }
  const origin = headers.get("origin");
  if (origin) {
    const hosts = [headers.get("host"), headers.get("x-forwarded-host")].filter((h): h is string => !!h);
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new SecurityError("csrf_rejected", "Malformed Origin header.", 403);
    }
    if (!hosts.includes(originHost)) {
      throw new SecurityError("csrf_rejected", "Cross-origin mutation rejected.", 403);
    }
  }
}

export function clientKey(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (fwd || headers.get("x-real-ip") || "local").slice(0, 64);
}
