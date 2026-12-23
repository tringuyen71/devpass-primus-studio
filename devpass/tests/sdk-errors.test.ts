import { describe, expect, it } from "vitest";
import { BackendAttestationError, describeSdkError, runBackendAttestation, summariseRequest, type CoreSdk, type CoreSdkLoader } from "../src/lib/primus/core-sdk";
import { describeLiveStatus } from "../src/lib/live-status";
import { getCapabilities, readEnv } from "../src/lib/config";
import type { AttestationDiagnostics } from "../src/lib/types";

const SECRET = "0x" + "7a".repeat(32);
const APP = "0xaccbf041648940935c0b68487fe1477f225d7cf9";

/** Mimics the SDK's ZkAttestationError: a generic message for unmapped codes, and the raw algorithm result in `data`. */
function sdkError(code: string, data: Record<string, unknown>, message = "Undefined error. Please try again later.") {
  return Object.assign(new Error(message), { name: "ZkAttestationError", code, data });
}

function failingLoader(errors: unknown[], calls: { n: number } = { n: 0 }): CoreSdkLoader {
  return async () => ({
    PrimusCoreTLS: class implements CoreSdk {
      async init() {}
      generateRequestParams() { return { toJsonString: () => "{}" }; }
      async startAttestation(): Promise<unknown> { throw errors[Math.min(calls.n++, errors.length - 1)]; }
      verifyAttestation() { return false; }
      async close() {}
    },
  });
}

const run = (loader: CoreSdkLoader, onDiagnostics?: (d: AttestationDiagnostics) => void) =>
  runBackendAttestation({ loader, appId: APP, appSecret: SECRET, username: "octocat", recipient: "0x" + "ab".repeat(20), additionParams: "{}", timeoutMs: 40_000, onDiagnostics });

describe("describeSdkError", () => {
  it("recovers the real code from retdesc when the SDK errlog code is 0 (the 'Undefined error' case)", () => {
    const d = describeSdkError(
      sdkError("0", { retcode: "2", retdesc: "10003:run_client do_offline exception: connect to pado error", details: { errlog: { code: "0" }, offline: { status: "12", statusDescription: "RUNNING", errlog: { code: "10003" } } } }),
    );
    expect(d.code).toBe("10003");
    expect(d.messageIsGeneric).toBe(true);
    expect(d.retcode).toBe("2");
    expect(d.retdesc).toContain("connect to pado error");
    expect(d.stages).toEqual([{ stage: "offline", status: "12", statusDescription: "RUNNING", errCode: "10003" }]);
  });

  it("keeps a mapped code and its sub code as they are", () => {
    const d = describeSdkError(Object.assign(new Error("Access blocked"), { name: "ZkAttestationError", code: "30001", subCode: "403", data: { retcode: "2" } }));
    expect(d).toMatchObject({ code: "30001", subCode: "403", messageIsGeneric: false });
  });

  it("never copies secrets or unknown payload fields", () => {
    const d = describeSdkError(sdkError("99999", { retcode: "2", retdesc: `bad signature ${SECRET}`, content: { privateData: "leak-me" }, appSignature: "sig-leak" }), [SECRET]);
    const json = JSON.stringify(d);
    expect(json).not.toContain(SECRET.slice(2));
    expect(json).not.toContain("leak-me");
    expect(json).not.toContain("sig-leak");
  });

  it("handles non-error throwables", () => {
    expect(describeSdkError(undefined).code).toBe("unknown");
    expect(describeSdkError("boom").name).toBe("Error");
  });
});

describe("summariseRequest", () => {
  it("lists host, path, header names and parse paths, never header values", () => {
    const r = summariseRequest("octocat", "{}");
    expect(r).toMatchObject({ method: "GET", host: "api.github.com", path: "/users/octocat", algorithm: "proxytls", resultType: "plain" });
    expect(r.headerNames).toEqual(["User-Agent", "Accept"]);
    expect(r.parsePaths).toEqual(["$.login", "$.id", "$.created_at", "$.public_repos", "$.followers"]);
    expect(JSON.stringify(r)).not.toContain("vnd.github");
  });
});

describe("backend attestation failures", () => {
  it("surfaces the real code and algorithm description instead of 'Undefined error'", async () => {
    let diag: AttestationDiagnostics | null = null;
    const e = sdkError("0", { retcode: "2", retdesc: "10003:connect to pado error", details: { errlog: { code: "0" } } });
    const err = await run(failingLoader([e, e]), (d) => (diag = d)).catch((x: unknown) => x);
    expect(err).toBeInstanceOf(BackendAttestationError);
    const m = (err as Error).message;
    expect(m).toContain("Primus error 10003");
    expect(m).toContain("connect to pado error");
    expect(m).toContain("[phase: attest");
    expect(m).not.toContain("Undefined error");
    const d = diag as unknown as AttestationDiagnostics;
    expect(d.sdkError?.code).toBe("10003");
    expect(d.request?.host).toBe("api.github.com");
    expect(d.attempts).toHaveLength(2);
  });

  it("retries once on a transient network code and then succeeds", async () => {
    const calls = { n: 0 };
    const loader: CoreSdkLoader = async () => ({
      PrimusCoreTLS: class implements CoreSdk {
        async init() {}
        generateRequestParams() { return { toJsonString: () => "{}" }; }
        async startAttestation(): Promise<unknown> {
          if (calls.n++ === 0) throw sdkError("10004", { retcode: "2" }, "Connection to the data source server was interrupted");
          return { recipient: "0x" + "ab".repeat(20), request: { url: "https://api.github.com/users/octocat", header: "", method: "GET", body: "" }, reponseResolve: [], data: "{}", attConditions: "[]", timestamp: Date.now(), additionParams: "{}", attestors: [{ attestorAddr: "0x" + "11".repeat(20), url: "x" }], signatures: ["0x" + "22".repeat(65)] };
        }
        verifyAttestation() { return true; }
        async close() {}
      },
    });
    let diag: AttestationDiagnostics | null = null;
    await run(loader, (d) => (diag = d));
    expect(calls.n).toBe(2);
    const d = diag as unknown as AttestationDiagnostics;
    expect(d.failedPhase).toBeNull();
    expect(d.attempts).toHaveLength(1);
  });

  it("does not retry a definitive error (blocked by the data source)", async () => {
    const calls = { n: 0 };
    const e = Object.assign(new Error("Access blocked"), { name: "ZkAttestationError", code: "30001", subCode: "403", data: { retcode: "2" } });
    await expect(run(failingLoader([e], calls))).rejects.toThrow(/30001:403/);
    expect(calls.n).toBe(1);
  });
});

describe("describeLiveStatus", () => {
  it("is 'not configured' only when attestation itself cannot run", () => {
    const none = describeLiveStatus(getCapabilities(readEnv({})));
    expect(none.level).toBe("none");
    expect(none.title).toBe("LIVE MODE NOT CONFIGURED");
    expect(none.missing).toContain("PRIMUS_APP_SECRET");
  });

  it("says attestation is ready and names what proofs and passports still need", () => {
    const s = describeLiveStatus(getCapabilities(readEnv({ PRIMUS_APP_SECRET: SECRET })));
    expect(s.level).toBe("partial");
    expect(s.title).toBe("LIVE ATTESTATION READY");
    expect(s.body).toMatch(/DVC, proof verification and passport issuance are not configured/);
    expect(s.missing).toEqual(expect.arrayContaining(["PRIMUS_DVC_ENDPOINT", "PRIMUS_DVC_PROGRAM_ID", "PRIMUS_VERIFIER_ENDPOINT"]));
    expect(`${s.title} ${s.body}`).not.toMatch(/MODE NOT CONFIGURED/i);
  });
});
