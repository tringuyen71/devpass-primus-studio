import { describe, expect, it } from "vitest";
import { WarmupError, warmWasm, type EmscriptenModule } from "@/lib/primus/wasm-warmup";
import { BackendAttestationError, probeCoreRuntime, runBackendAttestation, type CoreSdk, type CoreSdkLoader } from "@/lib/primus/core-sdk";
import { PrimusAttestationSchema } from "@/lib/primus/schema";
import type { AttestationDiagnostics } from "@/lib/types";

/** A stand-in for the Emscripten module: becomes ready after `delayMs`, like async WASM compile. */
function fakeModule(delayMs: number): EmscriptenModule {
  const mod: EmscriptenModule = {};
  setTimeout(() => {
    mod.calledRun = true;
    mod.onRuntimeInitialized?.();
  }, delayMs);
  return mod;
}

describe("WASM warm-up (fix for 'WASM module initialization timeout.')", () => {
  it("waits for a slow cold start with its own deadline, then reports it as cold", async () => {
    const mod = fakeModule(60);
    const t = await warmWasm(2_000, async () => mod);
    expect(t.alreadyWarm).toBe(false);
    expect(t.wasmReadyMs).toBeGreaterThanOrEqual(40);
  });

  it("makes the SDK's late `onRuntimeInitialized = fn` fire immediately on an initialised module", async () => {
    const mod = fakeModule(10);
    await warmWasm(2_000, async () => mod);
    // This is exactly what the SDK does on its (second) init() in the same process.
    const fired = await new Promise<boolean>((resolve) => {
      mod.onRuntimeInitialized = () => resolve(true);
      setTimeout(() => resolve(false), 500);
    });
    expect(fired).toBe(true);
  });

  it("treats an already-initialised module as warm", async () => {
    const mod: EmscriptenModule = { calledRun: true };
    const t = await warmWasm(1_000, async () => mod);
    expect(t.alreadyWarm).toBe(true);
    const fired = await new Promise<boolean>((resolve) => {
      mod.onRuntimeInitialized = () => resolve(true);
      setTimeout(() => resolve(false), 300);
    });
    expect(fired).toBe(true);
  });

  it("times out honestly with a WarmupError when the runtime never becomes ready", async () => {
    await expect(warmWasm(1_000, async () => ({}))).rejects.toBeInstanceOf(WarmupError);
  }, 5_000);
});

describe("backend run diagnostics", () => {
  const attestation = {
    recipient: "0x0000000000000000000000000000000000000001",
    request: { url: "https://api.github.com/users/x", header: "{}", method: "GET", body: "" },
    reponseResolve: [{ keyName: "login", parseType: "json", parsePath: "$.login" }],
    data: '{"login":"x"}',
    attConditions: "[]",
    timestamp: 1_700_000_000_000,
    additionParams: "{}",
    attestors: [{ attestorAddr: "0x0000000000000000000000000000000000000002", url: "wss://x" }],
    signatures: ["0xaa"],
  };
  const loader = (startAttestation: () => Promise<unknown>): CoreSdkLoader => async () => ({
    PrimusCoreTLS: class implements CoreSdk {
      async init() { return true; }
      generateRequestParams() { return { toJsonString: () => "{}" }; }
      startAttestation = startAttestation;
      verifyAttestation() { return true; }
      async close() { /* nothing */ }
    },
  });
  const input = { appId: "0xapp", appSecret: "0x" + "ab".repeat(32), username: "x", recipient: "0x0000000000000000000000000000000000000001", additionParams: "{}" };

  it("reports phase timings on success", async () => {
    let diag: AttestationDiagnostics | undefined;
    const out = await runBackendAttestation({ ...input, loader: loader(async () => attestation), onDiagnostics: (d) => (diag = d) });
    expect(PrimusAttestationSchema.safeParse(out).success).toBe(true);
    expect(diag?.phases.map((p) => p.name)).toEqual(["sdk_init", "attest"]);
    expect(diag?.failedPhase).toBeNull();
    expect(diag?.node).toBe(process.version);
  });

  it("names the failed phase in both the diagnostics and the error, without the secret", async () => {
    let diag: AttestationDiagnostics | undefined;
    const err = await runBackendAttestation({
      ...input,
      loader: loader(async () => { throw Object.assign(new Error(`Attestation timed out for ${input.appSecret}`), { code: "01000" }); }),
      onDiagnostics: (d) => (diag = d),
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BackendAttestationError);
    const e = err as BackendAttestationError;
    expect(e.code).toBe("01000");
    expect(e.phase).toBe("attest");
    expect(e.message).toContain("[phase: attest");
    expect(e.message).not.toContain(input.appSecret);
    expect(diag?.failedPhase).toBe("attest");
  });

  it("reports an init failure as the sdk_init phase", async () => {
    const failing: CoreSdkLoader = async () => ({ PrimusCoreTLS: class { async init(): Promise<never> { throw new Error("no nodes"); } async close() { /* nothing */ } } as unknown as new () => CoreSdk });
    let diag: AttestationDiagnostics | undefined;
    const err = (await runBackendAttestation({ ...input, loader: failing, onDiagnostics: (d) => (diag = d) }).catch((e: unknown) => e)) as BackendAttestationError;
    expect(diag?.failedPhase).toBe("sdk_init");
    expect(err.message).toContain("no nodes");
    expect(err.phase).toBe("sdk_init");
  });

  it("the runtime probe returns diagnostics and never fakes success", async () => {
    const bad: CoreSdkLoader = async () => { throw new Error("cannot load"); };
    const probe = await probeCoreRuntime("0xapp", bad);
    expect(probe.ok).toBe(false);
    expect(probe.error).toContain("cannot load");
  });
});

// Real SDK, real network. Run with DEVPASS_NETWORK_TESTS=1 (reproduces the warm second init that used to time out).
describe.skipIf(process.env.DEVPASS_NETWORK_TESTS !== "1")("real core SDK runtime (network)", () => {
  it("initialises twice in one process and the second run is warm", async () => {
    const first = await probeCoreRuntime("0xaccbf041648940935c0b68487fe1477f225d7cf9");
    expect(first.error).toBeNull();
    expect(first.ok).toBe(true);
    const second = await probeCoreRuntime("0xaccbf041648940935c0b68487fe1477f225d7cf9");
    expect(second.ok).toBe(true);
    expect(second.warm).toBe(true);
    expect(second.durationMs).toBeLessThan(first.durationMs);
  }, 90_000);
});

// Real SDK with a THROWAWAY key (not a Primus secret): shows the error shape and that it is fully described.
describe.skipIf(process.env.DEVPASS_NETWORK_TESTS !== "1")("real core SDK attestation error shape (network, dummy key)", () => {
  it("reports the real code, algorithm description, request summary and attempts", async () => {
    const { runBackendAttestation, BackendAttestationError } = await import("../src/lib/primus/core-sdk");
    const { generatePrivateKey } = await import("viem/accounts");
    const key = generatePrivateKey();
    let diag: import("../src/lib/types").AttestationDiagnostics | null = null;
    const err = await runBackendAttestation({
      appId: "0xaccbf041648940935c0b68487fe1477f225d7cf9",
      appSecret: key,
      username: "octocat",
      recipient: "0x" + "ab".repeat(20),
      additionParams: JSON.stringify({ n: "x" }),
      timeoutMs: 40_000,
      onDiagnostics: (d) => (diag = d),
    }).then(() => null, (e: unknown) => e);
    console.info("NETWORK-TEST message:", (err as Error)?.message);
    console.info("NETWORK-TEST diagnostics:", JSON.stringify(diag));
    expect(err).toBeInstanceOf(BackendAttestationError);
    expect((err as Error).message).not.toContain(key);
    expect(JSON.stringify(diag)).not.toContain(key.slice(2));
    expect(diag).not.toBeNull();
  }, 60_000);
});
