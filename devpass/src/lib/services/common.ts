import { readEnv, type ServerEnv } from "../config";
import { getProvider } from "../providers";
import type { PrimusProvider } from "../providers/types";
import { SecurityError, audit } from "../security";
import { getStore, type Store } from "../store";
import type { AppMode, Attestation, Passport, Proof } from "../types";
import { computeScore } from "../scoring";

/** Everything a service needs. Injectable so tests control time and providers. */
export interface Ctx {
  mode: AppMode;
  now: Date;
  store: Store;
  env: ServerEnv;
  provider: PrimusProvider;
}

export function makeCtx(mode: AppMode, overrides: Partial<Ctx> = {}): Ctx {
  return {
    mode,
    now: new Date(),
    store: getStore(),
    env: readEnv(),
    provider: overrides.provider ?? getProvider(mode),
    ...overrides,
  };
}

export class ServiceError extends SecurityError {}

export function fail(code: string, message: string, status = 400): never {
  throw new ServiceError(code, message, status);
}

export function log(ctx: Ctx, action: string, ok: boolean, targetId: string | null, detail: string): void {
  audit({ mode: ctx.mode, action, ok, targetId, detail: detail.slice(0, 300), at: ctx.now }, ctx.store);
}

/** Strips server-only data (profile snapshot) from an attestation. */
export function publicAttestation(a: Attestation): Omit<Attestation, "profile"> {
  const { profile: _profile, ...rest } = a;
  void _profile;
  return rest;
}

export function publicProof(p: Proof): Proof {
  return p;
}

/** Redacts raw inputs unless the passport holder opted to reveal them. */
export function publicPassport(p: Passport): Passport {
  if (p.disclosure.revealInputs) return p;
  return {
    ...p,
    breakdown: {
      ...p.breakdown,
      categories: p.breakdown.categories.map((c) => ({
        ...c,
        components: c.components.map((x) => ({ ...x, input: null })),
      })),
    },
    credentials: p.credentials.map((c) => ({ ...c, value: null })),
  };
}

export function recomputeScore(att: Attestation, at: Date) {
  if (!att.profile) fail("no_profile", "Attestation has no GitHub snapshot.", 409);
  return computeScore(att.profile, at);
}

export const sameSubject = (
  a: { username: string; githubId: number | null },
  b: { username: string; githubId: number | null },
): boolean =>
  a.username.toLowerCase() === b.username.toLowerCase() && a.githubId === b.githubId;
