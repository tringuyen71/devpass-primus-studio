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
import type { AttestationDiagnostics, AttestationMode, AttestationRequestSummary, NetworkProbe, PrimusAttestation, SdkErrorDetail } from "../types";
import { probePrimusNetwork } from "./net-probe";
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
  readonly detail: SdkErrorDetail | null;
  constructor(code: string, message: string, phase = "attest", detail: SdkErrorDetail | null = null) {
    super(message);
    this.name = "BackendAttestationError";
    this.code = code;
    this.phase = phase;
    this.detail = detail;
  }
}

/* ------------------------------------------------------------------ safe diagnostics */

function clean(v: unknown, secrets: (string | null | undefined)[], max = 240): string | null {
  if (v === undefined || v === null || typeof v === "object") return null;
  const text = redact(String(v), secrets).replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : null;
}

/**
 * The SDK shows its generic "Undefined error" text for any code it has no entry for, which hides the
 * real code. This keeps the code, the algorithm return code/description and the per-stage status, and
 * nothing else (no request headers, no signatures, no raw payload).
 */
export function describeSdkError(e: unknown, secrets: (string | null | undefined)[] = []): SdkErrorDetail {
  const err = (e ?? {}) as { name?: unknown; code?: unknown; subCode?: unknown; message?: unknown; data?: unknown };
  const data = typeof err.data === "object" && err.data !== null ? (err.data as Record<string, unknown>) : {};
  const details = typeof data.details === "object" && data.details !== null ? (data.details as Record<string, unknown>) : {};
  const errlogRaw = typeof details.errlog === "object" && details.errlog !== null ? (details.errlog as Record<string, unknown>) : null;
  const stages = Object.entries(details)
    .filter(([, v]) => typeof v === "object" && v !== null && ("status" in (v as object) || "errlog" in (v as object)))
    .map(([stage, v]) => {
      const o = v as { status?: unknown; statusDescription?: unknown; errlog?: { code?: unknown } };
      return { stage: stage.slice(0, 40), status: clean(o.status, secrets, 20), statusDescription: clean(o.statusDescription, secrets, 60), errCode: clean(o.errlog?.code, secrets, 20) };
    });
  const sdkCode = clean(err.code, secrets, 30) ?? "unknown";
  const message = typeof err.message === "string" ? err.message : "";
  const retdesc = clean(data.retdesc, secrets);
  // errlog.code "0" (or none) makes the SDK print "Undefined error"; the real code leads retdesc ("10003:...").
  const fromDesc = /^(\d{4,6}):/.exec(retdesc ?? "")?.[1];
  const code = ["0", "", "unknown", "99999"].includes(sdkCode) && fromDesc ? fromDesc : sdkCode;
  return {
    name: clean(err.name, secrets, 60) ?? "Error",
    code,
    subCode: clean(err.subCode, secrets, 30),
    messageIsGeneric: /^Undefined error/i.test(message) || (sdkCode !== code && !NET_TEXT[code]),
    retcode: clean(data.retcode, secrets, 10),
    retdesc,
    errlog: errlogRaw ? { code: clean(errlogRaw.code, secrets, 20), type: clean(errlogRaw.type, secrets, 60), desc: clean(errlogRaw.desc, secrets) } : null,
    stages,
  };
}

/** Human message that always carries the real code and the algorithm's own description. */
export function sdkErrorMessage(d: SdkErrorDetail, sdkMessage: string): string {
  const head = `Primus error ${d.code}${d.subCode ? `:${d.subCode}` : ""}`;
  const text = NET_TEXT[d.code] ?? (d.messageIsGeneric ? "the SDK has no text for this code" : sdkMessage);
  const why = d.retdesc ?? d.errlog?.desc;
  return why ? `${head}: ${text} (${why})` : `${head}: ${text}`;
}

/** SDK texts for network-class codes, used when the SDK itself shows only its generic message. */
const NET_TEXT: Record<string, string> = {
  "10001": "unstable connection to the Primus network",
  "10002": "connection to the Primus network interrupted during attestation",
  "10003": "connection to the Primus attestation server (algorithm node) failed or was interrupted",
  "10004": "connection to the data source through the Primus proxy failed or was interrupted",
};

export function summariseRequest(username: string, additionParams: string, algorithm: "proxytls" | "mpctls" = "proxytls"): AttestationRequestSummary {
  const { request, responseResolves } = buildGithubAttestationRequest(username);
  const u = new URL(request.url);
  return {
    method: request.method,
    host: u.host,
    path: u.pathname,
    headerNames: Object.keys(request.header),
    parsePaths: responseResolves.map((r) => r.parsePath),
    algorithm,
    resultType: "plain",
    additionParamsBytes: additionParams.length,
  };
}

type Algorithm = "proxytls" | "mpctls";

/** Which zkTLS model an attempt uses. auto = official default first, then the other endpoint, then the default again. */
export function algorithmFor(mode: AttestationMode, attempt: number): Algorithm {
  if (mode === "proxytls" || mode === "mpctls") return mode;
  return (["proxytls", "mpctls", "proxytls"] as const)[Math.min(attempt, 3) - 1];
}

const MAX_ATTEMPTS = 3;
const DEFAULT_BACKOFF_MS = [1_500, 3_000];
const isNetworkCode = (code: string) => /^100\d\d$/.test(code) || code === "99999" || code === "50006" || code === "50009";
/** Network-class codes worth one retry; 99999 is the SDK's catch-all. */
const RETRYABLE = new Set(["10001", "10002", "10003", "10004", "50006", "50009", "99999"]);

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
  request: AttestationRequestSummary | undefined;
  sdkError: SdkErrorDetail | null = null;
  attempts: { attempt: number; algorithm: string; code: string; retcode: string | null; ms: number }[] = [];
  configuredMode: AttestationMode | undefined;
  network: NetworkProbe | null = null;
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
      request: this.request,
      sdkError: this.sdkError,
      attempts: this.attempts.length ? this.attempts : undefined,
      configuredMode: this.configuredMode,
      network: this.network,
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
  /** zkTLS model (PRIMUS_ATTESTATION_MODE). Default auto. */
  mode?: AttestationMode;
  /** Pauses before attempt 2 and 3 (tests pass [0, 0]). */
  backoffMs?: number[];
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
      const mode = input.mode ?? "auto";
      const backoff = input.backoffMs ?? DEFAULT_BACKOFF_MS;
      clock.configuredMode = mode;
      let raw: unknown;
      for (let attempt = 1; ; attempt++) {
        const algorithm = algorithmFor(mode, attempt);
        clock.request = summariseRequest(input.username, input.additionParams, algorithm);
        const attRequest = sdk.generateRequestParams(request, responseResolves, {
          userAddress: input.recipient,
          additionParams: input.additionParams,
          attMode: { algorithmType: algorithm, resultType: "plain" },
        });
        const started = Date.now();
        // Leave time for the retries that may follow.
        const share = attempt < MAX_ATTEMPTS ? 0.6 : 1;
        const attemptTimeout = Math.max(8_000, Math.floor((deadline - started - 1_500) * share));
        try {
          raw = await clock.run("attest", () => sdk!.startAttestation(attRequest, Math.min(attemptTimeout, Math.max(5_000, deadline - Date.now() - 1_500))));
          clock.failedPhase = null;
          break;
        } catch (e) {
          const d = describeSdkError(e, secrets);
          clock.sdkError = d;
          clock.attempts.push({ attempt, algorithm, code: `${d.code}${d.subCode ? `:${d.subCode}` : ""}`, retcode: d.retcode, ms: Date.now() - started });
          const pause = backoff[Math.min(attempt - 1, backoff.length - 1)] ?? 0;
          if (attempt >= MAX_ATTEMPTS || !RETRYABLE.has(d.code) || deadline - Date.now() < 12_000 + pause) throw e;
          await new Promise((r) => setTimeout(r, pause));
        }
      }
      const parsed = PrimusAttestationSchema.safeParse(raw);
      if (!parsed.success) throw new BackendAttestationError("bad_shape", "Primus returned an attestation in an unexpected shape.", "attest");
      return parsed.data as PrimusAttestation;
    } catch (e) {
      // Connection failures: find out whether this host can open a WebSocket to the Primus network at all.
      if (sdk?.algoUrls && clock.sdkError && isNetworkCode(clock.sdkError.code)) {
        const u = sdk.algoUrls;
        clock.network = await probePrimusNetwork([
          { name: "algorithm node (proxytls)", url: u.primusProxyUrl },
          { name: "algorithm node (mpctls)", url: u.primusMpcUrl },
          { name: "tls proxy", url: u.proxyUrl },
        ]).catch(() => null);
      }
      // A failed session may be left in an unknown state: rebuild it next time.
      if (cached || sessionStore().current?.sdk === sdk) resetCoreSession();
      if (!input.loader && sdk) await sdk.close().catch(() => undefined);
      const phase = clock.failedPhase ?? "attest";
      if (e instanceof BackendAttestationError) throw withPhaseNote(e, phase, clock);
      if (e instanceof WarmupError) throw new BackendAttestationError("wasm_timeout", e.message, "wasm_ready");
      const detail = describeSdkError(e, secrets);
      clock.sdkError = detail;
      const sdkMsg = typeof (e as { message?: unknown }).message === "string" && (e as { message: string }).message ? (e as { message: string }).message : "The Primus attestation did not complete.";
      throw withPhaseNote(new BackendAttestationError(detail.code === "unknown" ? "primus_error" : detail.code, sdkErrorMessage(detail, redact(sdkMsg, secrets)), phase, detail), phase, clock);
    } finally {
      if (input.loader && sdk) await sdk.close().catch(() => undefined);
      input.onDiagnostics?.(clock.report());
    }
  });
}

/** Appends where it failed and whether the instance was cold, so a user can act on it. */
function withPhaseNote(e: BackendAttestationError, phase: string, clock: PhaseClock): BackendAttestationError {
  const note = ` [phase: ${phase}, ${clock.report().totalMs} ms elapsed${clock.cold ? ", cold start" : ""}]`;
  return e.message.includes("[phase:") ? e : new BackendAttestationError(e.code, e.message + note, phase, e.detail);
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
  /** Present when asked: can this host open WebSocket connections to the Primus network? */
  network: NetworkProbe | null;
  error: string | null;
}

/**
 * Loads the core SDK, starts its WASM runtime and node discovery, keeping the
 * session warm for the next request. Needs no secret and runs no attestation.
 */
export async function probeCoreRuntime(appId: string, loader?: CoreSdkLoader, timeoutMs = 45_000, appSecret?: string, connect = false): Promise<RuntimeProbe> {
  const started = Date.now();
  const clock = new PhaseClock();
  const base = { sdk: "@primuslabs/zktls-core-sdk" as const };
  try {
    const { sdk, cached } = await ensureSession({ loader, appId, appSecret, deadline: started + timeoutMs }, clock);
    let network: NetworkProbe | null = null;
    if (connect && sdk.algoUrls) {
      const u = sdk.algoUrls;
      network = await probePrimusNetwork([
        { name: "algorithm node (proxytls)", url: u.primusProxyUrl },
        { name: "algorithm node (mpctls)", url: u.primusMpcUrl },
        { name: "tls proxy", url: u.proxyUrl },
      ]).catch(() => null);
    }
    if (loader) await sdk.close().catch(() => undefined);
    return { ok: true, ...base, durationMs: Date.now() - started, nodesReachable: !!sdk.algoUrls?.primusProxyUrl, warm: cached, diagnostics: clock.report(), network, error: null };
  } catch (e) {
    return { ok: false, ...base, durationMs: Date.now() - started, nodesReachable: false, warm: false, diagnostics: clock.report(), network: null, error: redact((e as Error).message || "Core SDK failed to initialise.", []) };
  }
}
