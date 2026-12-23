/**
 * Backend zkTLS attestation with the official @primuslabs/zktls-core-sdk
 * (class `PrimusCoreTLS`). Method names below were read from the installed
 * package (v0.3.x, dist/index.js), not guessed:
 *   init(appId, appSecret?, mode = "auto")           mode: auto | native | wasm
 *   generateRequestParams(request, responseResolves, userAddressOrOptions) -> AttRequest
 *   startAttestation(attRequest, timeoutMs?)         signs with appSecret, runs zkTLS, resolves the attestation
 *   verifyAttestation(attestation)                   signer == Primus production attestor
 *   close()
 * The package ships broken .d.ts files (its types import from itself), so the
 * minimal surface used here is declared locally.
 * Sources: https://github.com/primus-labs/zktls-js-sdk (same attestation format),
 * https://docs-test.padolabs.org/build/developer-hub, https://dev.primuslabs.xyz
 */
import type { PrimusAttestation } from "../types";
import { PrimusAttestationSchema } from "./schema";

export interface CoreAttRequest {
  toJsonString(): string;
}

export interface CoreSdk {
  algoUrls?: { primusMpcUrl?: string; primusProxyUrl?: string; proxyUrl?: string };
  init(appId: string, appSecret?: string, mode?: "auto" | "native" | "wasm"): Promise<unknown>;
  generateRequestParams(
    request: { url: string; method: string; header: Record<string, string>; body: string },
    responseResolves: { keyName: string; parseType: string; parsePath: string }[],
    options: { userAddress: string; additionParams?: string; attMode?: { algorithmType: "proxytls" | "mpctls"; resultType?: "plain" | "cipher" } },
  ): CoreAttRequest;
  startAttestation(input: CoreAttRequest, timeoutMs?: number): Promise<unknown>;
  verifyAttestation(attestation: unknown): boolean;
  close(): Promise<void>;
}

export type CoreSdkLoader = () => Promise<{ PrimusCoreTLS: new () => CoreSdk }>;

/** Runtime import (kept external by next.config `serverExternalPackages`). */
export const loadCoreSdk: CoreSdkLoader = async () =>
  (await import("@primuslabs/zktls-core-sdk")) as unknown as { PrimusCoreTLS: new () => CoreSdk };

/** Fields revealed in the attestation `data`, keyed by name. */
export const GITHUB_FIELDS = ["login", "id", "created_at", "public_repos", "followers"] as const;

/** The attested request: public GitHub user endpoint, no GitHub auth. */
export function buildGithubAttestationRequest(username: string) {
  return {
    request: {
      url: `https://api.github.com/users/${username}`,
      method: "GET",
      // GitHub rejects requests without a User-Agent. `header` is an object (the SDK spreads it).
      header: { "User-Agent": "devpass-attestation", Accept: "application/vnd.github+json" },
      body: "",
    },
    responseResolves: GITHUB_FIELDS.map((f) => ({ keyName: f, parseType: "json", parsePath: `$.${f}` })),
  };
}

export class BackendAttestationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "BackendAttestationError";
    this.code = code;
  }
}

/** Removes secret material from any message before it is stored or returned. */
export function redact(message: string, secrets: (string | null | undefined)[]): string {
  let out = message;
  for (const s of secrets) {
    if (!s) continue;
    for (const variant of new Set([s, s.replace(/^0x/, "")])) if (variant.length >= 8) out = out.split(variant).join("[redacted]");
  }
  return out.replace(/0x[0-9a-fA-F]{64}\b/g, "[redacted]").slice(0, 400);
}

// The SDK allows one attestation at a time per process (error 00003): queue instead of failing.
let tail: Promise<unknown> = Promise.resolve();
function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
  const next = tail.then(fn, fn);
  tail = next.catch(() => undefined);
  return next;
}

export interface BackendRunInput {
  loader?: CoreSdkLoader;
  appId: string;
  appSecret: string;
  username: string;
  /** Address-shaped value binding the attestation to one challenge and account. */
  recipient: string;
  additionParams: string;
  timeoutMs?: number;
}

export async function runBackendAttestation(input: BackendRunInput): Promise<PrimusAttestation> {
  const secrets = [input.appSecret];
  return runExclusive(async () => {
    let sdk: CoreSdk | null = null;
    try {
      const { PrimusCoreTLS } = await (input.loader ?? loadCoreSdk)();
      sdk = new PrimusCoreTLS();
      await sdk.init(input.appId, input.appSecret, "auto");
      const { request, responseResolves } = buildGithubAttestationRequest(input.username);
      const attRequest = sdk.generateRequestParams(request, responseResolves, {
        userAddress: input.recipient,
        additionParams: input.additionParams,
        attMode: { algorithmType: "proxytls", resultType: "plain" },
      });
      const raw = await sdk.startAttestation(attRequest, input.timeoutMs ?? 120_000);
      const parsed = PrimusAttestationSchema.safeParse(raw);
      if (!parsed.success) throw new BackendAttestationError("bad_shape", "Primus returned an attestation in an unexpected shape.");
      return parsed.data as PrimusAttestation;
    } catch (e) {
      if (e instanceof BackendAttestationError) throw e;
      const err = e as { code?: unknown; message?: unknown };
      const code = typeof err.code === "string" || typeof err.code === "number" ? String(err.code) : "primus_error";
      const msg = typeof err.message === "string" && err.message ? err.message : "The Primus attestation did not complete.";
      throw new BackendAttestationError(code, redact(msg, secrets));
    } finally {
      await sdk?.close().catch(() => undefined);
    }
  });
}

export interface RuntimeProbe {
  ok: boolean;
  sdk: "@primuslabs/zktls-core-sdk";
  durationMs: number;
  /** Primus algorithm nodes were fetched and are reachable from this server. */
  nodesReachable: boolean;
  error: string | null;
}

/** Loads the core SDK and initialises its algorithm (WASM or native) without any secret. */
export async function probeCoreRuntime(appId: string, loader: CoreSdkLoader = loadCoreSdk): Promise<RuntimeProbe> {
  const started = Date.now();
  let sdk: CoreSdk | null = null;
  try {
    const { PrimusCoreTLS } = await loader();
    sdk = new PrimusCoreTLS();
    await sdk.init(appId, undefined, "auto");
    return { ok: true, sdk: "@primuslabs/zktls-core-sdk", durationMs: Date.now() - started, nodesReachable: !!sdk.algoUrls?.primusProxyUrl, error: null };
  } catch (e) {
    return { ok: false, sdk: "@primuslabs/zktls-core-sdk", durationMs: Date.now() - started, nodesReachable: false, error: redact((e as Error).message || "Core SDK failed to initialise.", []) };
  } finally {
    await sdk?.close().catch(() => undefined);
  }
}
