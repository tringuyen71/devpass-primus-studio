/**
 * In-memory store.
 *
 * NOTE FOR PRODUCTION: this store lives in one server process and is lost on
 * restart or redeploy, and is not shared across serverless instances. Replace
 * the `Store` interface implementation with a real database (see DATABASE_URL in
 * .env.example) before relying on DevPass for anything beyond a demo. Challenge
 * single-use, signature replay tracking and rate limits MUST move to shared
 * storage with atomic operations (e.g. unique constraints) in that case.
 */
import type { Attestation, AuditEntry, Challenge, Passport, PrimusAttestation, Proof } from "./types";

export interface Store {
  challenges: Map<string, Challenge>;
  attestations: Map<string, Attestation>;
  proofs: Map<string, Proof>;
  passports: Map<string, Passport>;
  /** Raw attestation payloads (server side only, never returned by the API). */
  payloads: Map<string, PrimusAttestation>;
  /** Raw proof fixtures keyed by proof id (server side only). */
  blobs: Map<string, string>;
  audit: AuditEntry[];
  /** sha256 of every attestation signature we have accepted (replay guard). */
  usedSignatures: Set<string>;
  rate: Map<string, { count: number; resetAt: number }>;
}

const KEY = "__devpass_store__";

function create(): Store {
  return {
    challenges: new Map(),
    attestations: new Map(),
    proofs: new Map(),
    passports: new Map(),
    payloads: new Map(),
    blobs: new Map(),
    audit: [],
    usedSignatures: new Set(),
    rate: new Map(),
  };
}

export function getStore(): Store {
  const g = globalThis as unknown as Record<string, Store | undefined>;
  return (g[KEY] ??= create());
}

export function resetStore(): Store {
  const g = globalThis as unknown as Record<string, Store | undefined>;
  g[KEY] = create();
  return g[KEY];
}

export const AUDIT_CAP = 500;
