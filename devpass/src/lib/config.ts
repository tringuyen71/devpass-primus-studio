/**
 * Server-side configuration and capability flags.
 *
 * SERVER ONLY. Reads secrets from process.env; never import from a client
 * component. Capability flags are derived here and exposed via /api/capabilities.
 */
import { serverEnvSource } from "./env-file";
import type { AppMode, AttestationMode, CapabilitiesResponse, CapabilityFlags, CapabilityKey, ConfigStatus } from "./types";

/** Production attestor address published in primus-labs/zktls-js-sdk (src/config/constants.ts). */
export const PRIMUS_PRODUCTION_ATTESTOR = "0x5Ed3176045F68617B0958a61ac1868875C98C14d";

/**
 * DevPass application ID created at https://dev.primuslabs.xyz (project "DevPass",
 * projectId 2135749818297880576). The Application ID is public and non-secret.
 * Overridable with PRIMUS_APP_ID. The matching Secret Key is NEVER in code: it
 * comes from the server-only PRIMUS_APP_SECRET.
 */
export const DEFAULT_PRIMUS_APP_ID = "0xaccbf041648940935c0b68487fe1477f225d7cf9";

export const LIMITS = {
  /** Challenge lifetime: how long the user has to complete the zkTLS session. */
  challengeTtlMs: 10 * 60 * 1000,
  /** Max age of an attestation (from its signed timestamp) when we verify it. */
  attestationMaxAgeMs: 24 * 60 * 60 * 1000,
  /** Lifetime of a verified attestation / proof as evidence. */
  evidenceTtlMs: 30 * 24 * 60 * 60 * 1000,
  /** Lifetime of an issued passport. */
  passportTtlMs: 30 * 24 * 60 * 60 * 1000,
  /** After this long since the attestation, public verification reports "stale". */
  staleAfterMs: 7 * 24 * 60 * 60 * 1000,
  /** Accepted clock skew for attestation timestamps in the future. */
  clockSkewMs: 2 * 60 * 1000,
} as const;

export interface ServerEnv {
  githubToken: string | null;
  primusAppId: string | null;
  primusAppIdSource: "env" | "default";
  primusAppSecret: string | null;
  primusTemplateId: string | null;
  zktlsEndpoint: string | null;
  attestorAddress: string;
  dvcEndpoint: string | null;
  dvcProgramId: string | null;
  verifierEndpoint: string | null;
  defaultMode: AppMode;
  /**
   * "background": the zkTLS session runs after the request returns (long-lived server).
   * "inline": the request waits for it and verifies it before answering (serverless,
   * where work after the response is not guaranteed). See `attestationInlineBudgetMs`.
   */
  attestationExecution: "background" | "inline";
  /** Total time one inline request may spend. Netlify's synchronous limit is 60 s. */
  attestationInlineBudgetMs: number;
  /**
   * zkTLS model for the backend path. proxytls is the SDK default. auto tries proxytls first and, on
   * connection failures only, mpctls on the next attempt (a different Primus endpoint), then proxytls again.
   */
  attestationMode: AttestationMode;
}

const clean = (v: string | undefined): string | null => {
  const t = (v ?? "").trim();
  return t.length > 0 ? t : null;
};

const DEFAULT_INLINE_BUDGET_MS = 50_000;

function clampBudget(raw: string | null): number {
  const n = raw ? Number(raw) : DEFAULT_INLINE_BUDGET_MS;
  return Number.isFinite(n) ? Math.min(55_000, Math.max(8_000, Math.round(n))) : DEFAULT_INLINE_BUDGET_MS;
}

/** Serverless hosts (Netlify/AWS Lambda/Vercel) run inline. Override with DEVPASS_ATTESTATION_EXECUTION. */
function attestationModeOf(v: string | undefined): AttestationMode {
  const m = (v ?? "").toLowerCase();
  return m === "proxytls" || m === "mpctls" ? m : "auto";
}

function executionMode(env: Record<string, string | undefined>): "background" | "inline" {
  const override = clean(env.DEVPASS_ATTESTATION_EXECUTION)?.toLowerCase();
  if (override === "inline" || override === "background") return override;
  const serverless = !!(clean(env.NETLIFY) || clean(env.AWS_LAMBDA_FUNCTION_NAME) || clean(env.VERCEL));
  return serverless ? "inline" : "background";
}

export function readEnv(env: Record<string, string | undefined> = serverEnvSource()): ServerEnv {
  return {
    githubToken: clean(env.GITHUB_TOKEN),
    primusAppId: clean(env.PRIMUS_APP_ID) ?? DEFAULT_PRIMUS_APP_ID,
    primusAppIdSource: clean(env.PRIMUS_APP_ID) ? "env" : "default",
    primusAppSecret: clean(env.PRIMUS_APP_SECRET)?.replace(/^["']|["']$/g, "") || null,
    primusTemplateId: clean(env.PRIMUS_GITHUB_TEMPLATE_ID),
    zktlsEndpoint: clean(env.PRIMUS_ZKTLS_ENDPOINT),
    attestorAddress: clean(env.PRIMUS_ATTESTOR_ADDRESS) ?? PRIMUS_PRODUCTION_ATTESTOR,
    dvcEndpoint: clean(env.PRIMUS_DVC_ENDPOINT),
    dvcProgramId: clean(env.PRIMUS_DVC_PROGRAM_ID),
    verifierEndpoint: clean(env.PRIMUS_VERIFIER_ENDPOINT),
    defaultMode: clean(env.NEXT_PUBLIC_APP_MODE)?.toLowerCase() === "live" ? "live" : "demo",
    attestationExecution: executionMode(env),
    attestationInlineBudgetMs: clampBudget(clean(env.DEVPASS_ATTESTATION_BUDGET_MS)),
    attestationMode: attestationModeOf(clean(env.PRIMUS_ATTESTATION_MODE) ?? undefined),
  };
}

const cap = (available: boolean, reason: string, missingEnv: string[] = []) => ({
  available,
  reason,
  missingEnv,
});

function missing(env: ServerEnv, pairs: [string, string | null][]): string[] {
  return pairs.filter(([, v]) => v === null).map(([k]) => k);
}

/** Demo capabilities: everything works, everything is simulated. */
export function demoCapabilities(): CapabilityFlags {
  const sim = "Simulated in Demo mode. Produces nothing verifiable.";
  return {
    github: cap(true, "Seeded sample profile (not real GitHub data)."),
    zktlsAttestation: cap(true, sim),
    attestationVerification: cap(true, sim),
    dvc: cap(true, sim),
    zkvmProof: cap(true, sim),
    proofVerification: cap(true, sim),
    passportIssuance: cap(true, sim),
    onchain: cap(false, "Not implemented. DevPass makes no onchain transactions."),
  };
}

export function liveCapabilities(env: ServerEnv = readEnv()): CapabilityFlags {
  // Backend path (primary): Primus zktls-core-sdk runs the zkTLS session on the server.
  // Needs the app id (built-in default) and the secret. No template, no extension.
  const attMissing = missing(env, [
    ["PRIMUS_APP_ID", env.primusAppId],
    ["PRIMUS_APP_SECRET", env.primusAppSecret],
  ]);
  const dvcMissing = missing(env, [
    ["PRIMUS_DVC_ENDPOINT", env.dvcEndpoint],
    ["PRIMUS_DVC_PROGRAM_ID", env.dvcProgramId],
  ]);
  const verifierMissing = missing(env, [["PRIMUS_VERIFIER_ENDPOINT", env.verifierEndpoint]]);

  const zktls = attMissing.length === 0;
  const dvc = dvcMissing.length === 0;
  const verifier = verifierMissing.length === 0;
  // Attestation verification is local signature recovery against the Primus
  // attestor address, so it only needs the attestor to be known (always true).
  const attVerify = true;
  const issuance = zktls && dvc && verifier;

  return {
    github: env.githubToken
      ? cap(true, "GitHub REST and GraphQL with token.")
      : cap(true, "Public GitHub REST only. Contribution calendar data will be reported as insufficient. Set GITHUB_TOKEN for full data.", ["GITHUB_TOKEN"]),
    zktlsAttestation: zktls
      ? cap(true, "Backend path: the server runs the zkTLS session for GET api.github.com/users/{login} with @primuslabs/zktls-core-sdk. No template or browser extension needed.")
      : cap(false, `Live attestation (backend path) needs ${attMissing.join(" and ")}.`, attMissing),
    attestationVerification: attVerify
      ? cap(true, `Signatures recovered locally and compared with attestor ${env.attestorAddress}.`)
      : cap(false, "Attestor unknown."),
    dvc: dvc
      ? cap(true, "Tasks are submitted to the DVC service (submitTask / getResult).")
      : cap(false, "DVC service endpoint or guest program ID is not configured.", dvcMissing),
    zkvmProof: dvc
      ? cap(true, "Proof generation runs in the DVC service's zkVM prover.")
      : cap(false, "Requires the DVC service.", dvcMissing),
    proofVerification: verifier
      ? cap(true, "Proofs are checked by your verifier service (DevPass adapter contract).")
      : cap(false, "No proof verifier is configured. Live proofs stay unverified.", verifierMissing),
    passportIssuance: issuance
      ? cap(true, "Passports are issued only from a verified attestation and a verified proof.")
      : cap(false, "Needs a verified attestation and a verified proof, so every upstream capability must be configured.", [
          ...new Set([...attMissing, ...dvcMissing, ...verifierMissing]),
        ]),
    onchain: cap(false, "Not implemented. DevPass makes no onchain transactions."),
  };
}

/** `0xaccbf0…7cf9`: enough to recognise the app, never the full value. */
export function maskId(id: string): string {
  return id.length <= 14 ? id : `${id.slice(0, 8)}…${id.slice(-4)}`;
}

/** Booleans and a masked public id only. Never contains a secret or a full URL. */
export function describeConfig(env: ServerEnv = readEnv()): ConfigStatus {
  return {
    primus: {
      appId: { configured: env.primusAppId !== null, masked: env.primusAppId ? maskId(env.primusAppId) : null, source: env.primusAppId ? env.primusAppIdSource : null },
      appSecretPresent: env.primusAppSecret !== null,
      templatePresent: env.primusTemplateId !== null,
      paths: {
        backend: {
          ready: env.primusAppId !== null && env.primusAppSecret !== null,
          missingEnv: [env.primusAppId === null ? "PRIMUS_APP_ID" : null, env.primusAppSecret === null ? "PRIMUS_APP_SECRET" : null].filter((x): x is string => x !== null),
        },
        extension: {
          ready: env.primusAppId !== null && env.primusAppSecret !== null && env.primusTemplateId !== null,
          missingEnv: [env.primusAppSecret === null ? "PRIMUS_APP_SECRET" : null, env.primusTemplateId === null ? "PRIMUS_GITHUB_TEMPLATE_ID" : null].filter((x): x is string => x !== null),
        },
      },
      attestor: { address: maskId(env.attestorAddress), isDefault: env.attestorAddress === PRIMUS_PRODUCTION_ATTESTOR },
    },
    dvc: {
      endpointPresent: env.dvcEndpoint !== null,
      programIdPresent: env.dvcProgramId !== null,
      configured: env.dvcEndpoint !== null && env.dvcProgramId !== null,
    },
    verifier: { endpointPresent: env.verifierEndpoint !== null },
    runtime: { attestationExecution: env.attestationExecution, inlineBudgetSeconds: Math.round(env.attestationInlineBudgetMs / 1000), attestationMode: env.attestationMode },
    github: { tokenPresent: env.githubToken !== null },
  };
}

export function getCapabilities(env: ServerEnv = readEnv(), mode?: AppMode): CapabilitiesResponse {
  const live = liveCapabilities(env);
  const demo = demoCapabilities();
  const m = mode ?? env.defaultMode;
  return {
    mode: m,
    active: m === "demo" ? demo : live,
    demo,
    live,
    liveConfigured: live.passportIssuance.available,
    liveAttestationReady: live.zktlsAttestation.available,
    defaultMode: env.defaultMode,
    config: describeConfig(env),
  };
}

export function capabilitiesFor(mode: AppMode, env: ServerEnv = readEnv()): CapabilityFlags {
  return mode === "demo" ? demoCapabilities() : liveCapabilities(env);
}

export class CapabilityUnavailableError extends Error {
  readonly capability: CapabilityKey;
  readonly missingEnv: string[];
  constructor(capability: CapabilityKey, reason: string, missingEnv: string[]) {
    super(
      `capability_unavailable: ${capability}. ${reason}${missingEnv.length ? ` Missing: ${missingEnv.join(", ")}.` : ""}`,
    );
    this.name = "CapabilityUnavailableError";
    this.capability = capability;
    this.missingEnv = missingEnv;
  }
}

export function requireCapability(mode: AppMode, key: CapabilityKey, env: ServerEnv = readEnv()): void {
  const c = capabilitiesFor(mode, env)[key];
  if (!c.available) throw new CapabilityUnavailableError(key, c.reason, c.missingEnv);
}
