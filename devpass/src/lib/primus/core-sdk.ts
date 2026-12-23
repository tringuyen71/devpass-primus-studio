/**
 * Backend zkTLS attestation with the official @primuslabs/zktls-core-sdk
 * (class `PrimusCoreTLS`). Method names below were read from the installed
 * package (v0.3.x, dist/index.js), not guessed:
 *   init(appId, appSecret?, mode = "auto")           mode: auto | native | wasm (DevPass uses "wasm")
 *   generateRequestParams(request, responseResolves, userAddressOrOptions) -> AttRequest
 *   startAttestation(attRequest, timeoutMs?)         signs with appSecret, runs zkTLS, resolves the attestation
 *   verifyAttestation(attestation)                   signer == Primus production attestor
 *   close()
 * The package ships broken .d.ts files (its types import from itself), so the
 * minimal surface used here is declared locally.
 * Sources: https://github.com/primus-labs/zktls-js-sdk (same attestation format),
 * https://docs-test.padolabs.org/build/developer-hub, https://dev.primuslabs.xyz
 */
import { createHash } from "node:crypto";
import type { AttestationDiagnostics, PrimusAttestation } from "../types";
import { WarmupError, warmWasm } from "./wasm-warmup";
import { PrimusAttestationSchema } from "./schema";

export interface CoreAttRequest {
  toJsonString(): string;
}

export interface CoreSdk {
  algoUrls?: { primusMpcUrl?: string; primusProxyUrl?: string; proxyUrl?: string; fetchNodes?: () => Promise<boolean> };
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
  readonly phase: string;
  constructor(code: string, message: string, phase = "attest") {
    super(message);
    this.name = "BackendAttestationError";
    this.code = code;
    this.phase = phase;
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

/* ------------------------------------------------------------------ warm session */

interface Session {
  sdk: CoreSdk;
  key: string;
  initializedAt: number;
  nodesAt: number;
}

const SESSION_KEY = "__devpass_core_session__";
const NODES_MAX_AGE_MS = 5 * 60 * 1000;
const bootedAt = Date.now();

function sessionStore(): { current: Session | null } {
  const g = globalThis as unknown as Record<string, { current: Session | null } | undefined>;
  return (g[SESSION_KEY] ??= { current: null });
}

const credKey = (appId: string, appSecret?: string) => createHash("sha256").update(`${appId}\u0000${appSecret ?? ""}`).digest("hex");

/** Drops the cached SDK session (after a failure, or in tests). The WASM module stays warm. */
export function resetCoreSession(): void {
  sessionStore().current = null;
}

class PhaseClock {
  readonly phases: { name: string; ms: number }[] = [];
  failedPhase: string | null = null;
  cold = false;
  private readonly t0 = Date.now();
  async run<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const s = Date.now();
    try {
      return await fn();
    } catch (e) {
      this.failedPhase = name;
      throw e;
    } finally {
      this.phases.push({ name, ms: Date.now() - s });
    }
  }
  report(): AttestationDiagnostics {
    return {
      coldStart: this.cold,
      phases: this.phases,
      totalMs: Date.now() - this.t0,
      failedPhase: this.failedPhase,
      instanceUptimeSec: Math.round((Date.now() - bootedAt) / 1000),
      node: process.version,
    };
  }
}

function withTimeout<T>(work: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(onTimeout()), Math.max(500, ms));
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

interface EnsureInput {
  loader?: CoreSdkLoader;
  appId: string;
  appSecret?: string;
  /** Epoch ms by which everything must be finished. */
  deadline: number;
}

/**
 * Returns an initialised SDK. With the default loader the instance is cached for
 * the life of the process (warm serverless instance), so a request does not pay
 * the WASM start-up and node discovery again. Injected loaders (tests) never cache.
 */
async function ensureSession(input: EnsureInput, clock: PhaseClock): Promise<{ sdk: CoreSdk; cached: boolean }> {
  const useCache = !input.loader;
  const key = credKey(input.appId, input.appSecret);
  const store = sessionStore();
  if (useCache && store.current && store.current.key === key) {
    const s = store.current;
    if (Date.now() - s.nodesAt > NODES_MAX_AGE_MS && s.sdk.algoUrls?.fetchNodes) {
      await clock.run("refresh_nodes", () => withTimeout(s.sdk.algoUrls!.fetchNodes!(), 8_000, () => new Error("Refreshing Primus nodes timed out."))).then(
        () => { s.nodesAt = Date.now(); },
        () => undefined,
      );
    }
    return { sdk: s.sdk, cached: true };
  }

  if (useCache) {
    // Our own, longer wait for the WASM runtime (the SDK hard-codes 5 s and breaks on warm instances).
    try {
      await clock.run("wasm_ready", () => warmWasm(Math.min(30_000, Math.max(5_000, input.deadline - Date.now() - 12_000))));
    } catch (e) {
      throw new BackendAttestationError("wasm_timeout", `${(e as Error).message} The serverless instance may be too slow on a cold start; retry once it is warm.`, "wasm_ready");
    }
  }

  const { PrimusCoreTLS } = await (input.loader ?? loadCoreSdk)();
  const sdk = new PrimusCoreTLS();
  try {
    await clock.run("sdk_init", () =>
      withTimeout(sdk.init(input.appId, input.appSecret, "wasm"), input.deadline - Date.now() - 8_000, () => new BackendAttestationError("init_timeout", "Primus SDK initialisation (algorithm nodes) timed out.", "sdk_init")),
    );
  } catch (e) {
    await sdk.close().catch(() => undefined);
    throw e;
  }
  clock.cold = true; // this request had to build the SDK session itself
  if (useCache) store.current = { sdk, key, initializedAt: Date.now(), nodesAt: Date.now() };
  return { sdk, cached: false };
}

export interface BackendRunInput {
  loader?: CoreSdkLoader;
  appId: string;
  appSecret: string;
  username: string;
  /** Address-shaped value binding the attestation to one challenge and account. */
  recipient: string;
  additionParams: string;
  /** Total time this run may take, including WASM start-up. */
  timeoutMs?: number;
  /** Called once with phase timings, on success and on failure. */
  onDiagnostics?: (d: AttestationDiagnostics) => void;
}

export async function runBackendAttestation(input: BackendRunInput): Promise<PrimusAttestation> {
  const secrets = [input.appSecret];
  return runExclusive(async () => {
    const clock = new PhaseClock();
    const deadline = Date.now() + (input.timeoutMs ?? 120_000);
    let sdk: CoreSdk | null = null;
    let cached = false;
    try {
      ({ sdk, cached } = await ensureSession({ loader: input.loader, appId: input.appId, appSecret: input.appSecret, deadline }, clock));
      const { request, responseResolves } = buildGithubAttestationRequest(input.username);
      const attRequest = sdk.generateRequestParams(request, responseResolves, {
        userAddress: input.recipient,
        additionParams: input.additionParams,
        attMode: { algorithmType: "proxytls", resultType: "plain" },
      });
      const raw = await clock.run("attest", () => sdk!.startAttestation(attRequest, Math.max(5_000, deadline - Date.now() - 1_500)));
      const parsed = PrimusAttestationSchema.safeParse(raw);
      if (!parsed.success) throw new BackendAttestationError("bad_shape", "Primus returned an attestation in an unexpected shape.", "attest");
      return parsed.data as PrimusAttestation;
    } catch (e) {
      // A failed session may be left in an unknown state: rebuild it next time.
      if (cached || sessionStore().current?.sdk === sdk) resetCoreSession();
      if (!input.loader && sdk) await sdk.close().catch(() => undefined);
      const phase = clock.failedPhase ?? "attest";
      if (e instanceof BackendAttestationError) throw withPhaseNote(e, phase, clock);
      if (e instanceof WarmupError) throw new BackendAttestationError("wasm_timeout", e.message, "wasm_ready");
      const err = e as { code?: unknown; message?: unknown };
      const code = typeof err.code === "string" || typeof err.code === "number" ? String(err.code) : "primus_error";
      const msg = typeof err.message === "string" && err.message ? err.message : "The Primus attestation did not complete.";
      throw withPhaseNote(new BackendAttestationError(code, redact(msg, secrets), phase), phase, clock);
    } finally {
      if (input.loader && sdk) await sdk.close().catch(() => undefined);
      input.onDiagnostics?.(clock.report());
    }
  });
}

/** Appends where it failed and whether the instance was cold, so a user can act on it. */
function withPhaseNote(e: BackendAttestationError, phase: string, clock: PhaseClock): BackendAttestationError {
  const note = ` [phase: ${phase}, ${clock.report().totalMs} ms elapsed${clock.cold ? ", cold start" : ""}]`;
  return e.message.includes("[phase:") ? e : new BackendAttestationError(e.code, e.message + note, phase);
}

export interface RuntimeProbe {
  ok: boolean;
  sdk: "@primuslabs/zktls-core-sdk";
  durationMs: number;
  /** Primus algorithm nodes were fetched and are reachable from this server. */
  nodesReachable: boolean;
  /** The SDK instance (and WASM runtime) was already warm in this process. */
  warm: boolean;
  diagnostics: AttestationDiagnostics | null;
  error: string | null;
}

/**
 * Loads the core SDK, starts its WASM runtime and node discovery, keeping the
 * session warm for the next request. Needs no secret and runs no attestation.
 */
export async function probeCoreRuntime(appId: string, loader?: CoreSdkLoader, timeoutMs = 45_000, appSecret?: string): Promise<RuntimeProbe> {
  const started = Date.now();
  const clock = new PhaseClock();
  const base = { sdk: "@primuslabs/zktls-core-sdk" as const };
  try {
    const { sdk, cached } = await ensureSession({ loader, appId, appSecret, deadline: started + timeoutMs }, clock);
    if (loader) await sdk.close().catch(() => undefined);
    return { ok: true, ...base, durationMs: Date.now() - started, nodesReachable: !!sdk.algoUrls?.primusProxyUrl, warm: cached, diagnostics: clock.report(), error: null };
  } catch (e) {
    return { ok: false, ...base, durationMs: Date.now() - started, nodesReachable: false, warm: false, diagnostics: clock.report(), error: redact((e as Error).message || "Core SDK failed to initialise.", []) };
  }
}
