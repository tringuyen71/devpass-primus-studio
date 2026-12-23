import { describe, expect, it } from "vitest";
import { BackendAttestationError, describeSdkError, runBackendAttestation, summariseRequest, type CoreSdk, type CoreSdkLoader } from "../src/lib/primus/core-sdk";
import { describeLiveStatus } from "../src/lib/live-status";
import { probePrimusNetwork } from "../src/lib/primus/net-probe";
import { websocketBlocked } from "../src/lib/net-status";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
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

const run = (loader: CoreSdkLoader, onDiagnostics?: (d: AttestationDiagnostics) => void, mode?: "auto" | "proxytls" | "mpctls") =>
  runBackendAttestation({ loader, appId: APP, appSecret: SECRET, username: "octocat", recipient: "0x" + "ab".repeat(20), additionParams: "{}", timeoutMs: 40_000, mode, backoffMs: [0, 0], onDiagnostics });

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
    expect(d.attempts).toHaveLength(3);
    expect(d.configuredMode).toBe("auto");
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

describe("attestation mode and retries", () => {
  function recordingLoader(modes: string[], failures: number): CoreSdkLoader {
    let n = 0;
    return async () => ({
      PrimusCoreTLS: class implements CoreSdk {
        async init() {}
        generateRequestParams(_r: unknown, _x: unknown, o: { attMode?: { algorithmType: string } }) {
          modes.push(o.attMode?.algorithmType ?? "none");
          return { toJsonString: () => "{}" };
        }
        async startAttestation(): Promise<unknown> {
          if (n++ < failures) throw sdkError("0", { retcode: "2", retdesc: "10003:connect to pado error" });
          return { recipient: "0x" + "ab".repeat(20), request: { url: "https://api.github.com/users/octocat", header: "", method: "GET", body: "" }, reponseResolve: [], data: "{}", attConditions: "[]", timestamp: Date.now(), additionParams: "{}", attestors: [{ attestorAddr: "0x" + "11".repeat(20), url: "x" }], signatures: ["0x" + "22".repeat(65)] };
        }
        verifyAttestation() { return true; }
        async close() {}
      },
    });
  }

  it("auto: proxytls first (the SDK default), mpctls on the second attempt, proxytls on the third", async () => {
    const modes: string[] = [];
    await run(recordingLoader(modes, 2));
    expect(modes).toEqual(["proxytls", "mpctls", "proxytls"]);
  });

  it("proxytls and mpctls modes never switch model", async () => {
    const a: string[] = [];
    await run(recordingLoader(a, 2), undefined, "proxytls");
    expect(a).toEqual(["proxytls", "proxytls", "proxytls"]);
    const b: string[] = [];
    await run(recordingLoader(b, 1), undefined, "mpctls");
    expect(b).toEqual(["mpctls", "mpctls"]);
  });

  it("gives up after three attempts and records each one with its model", async () => {
    let diag: AttestationDiagnostics | null = null;
    await expect(run(recordingLoader([], 99), (d) => (diag = d), "auto")).rejects.toThrow(/Primus error 10003/);
    const d = diag as unknown as AttestationDiagnostics;
    expect(d.attempts?.map((x) => x.algorithm)).toEqual(["proxytls", "mpctls", "proxytls"]);
  });

  it("reads PRIMUS_ATTESTATION_MODE, defaulting to auto and ignoring junk", () => {
    expect(readEnv({}).attestationMode).toBe("auto");
    expect(readEnv({ PRIMUS_ATTESTATION_MODE: "MPCTLS" }).attestationMode).toBe("mpctls");
    expect(readEnv({ PRIMUS_ATTESTATION_MODE: "proxytls" }).attestationMode).toBe("proxytls");
    expect(readEnv({ PRIMUS_ATTESTATION_MODE: "nonsense" }).attestationMode).toBe("auto");
    expect(getCapabilities(readEnv({ PRIMUS_ATTESTATION_MODE: "mpctls" })).config.runtime.attestationMode).toBe("mpctls");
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

describe("Primus network probe", () => {
  const any = /./;
  async function withServer<T>(fn: (port: number) => Promise<T>, reject = false): Promise<T> {
    const http = createServer((_req, res) => { res.statusCode = 403; res.end("no"); });
    if (!reject) new WebSocketServer({ server: http });
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    try { return await fn((http.address() as AddressInfo).port); } finally { http.closeAllConnections(); http.close(); }
  }

  it("never contacts a plain ws:// URL", async () => {
    await withServer(async (port) => {
      const p = await probePrimusNetwork([{ name: "node", url: `ws://127.0.0.1:${port}` }], 2_000, any).catch(() => null);
      // only wss:// is probed: a plain ws:// URL is skipped, never contacted
      expect(p?.results[0]).toMatchObject({ skipped: "host is not a known Primus host", ok: false });
    });
  });

  it("skips hosts outside the Primus allow-list and non-URLs without connecting", async () => {
    const p = await probePrimusNetwork([{ name: "evil", url: "wss://example.com/x" }, { name: "bad", url: "nope" }, { name: "none", url: undefined }]);
    expect(p.results.map((r) => r.skipped)).toEqual(["host is not a known Primus host", "not a valid URL"]);
    expect(websocketBlocked(p)).toBe(false);
  });

  it("reports a failed WebSocket with the network error and flags a blocked host", async () => {
    const p = await probePrimusNetwork([{ name: "node", url: "wss://localhost:1/x" }], 2_000, /localhost/);
    const ws = p.results.find((r) => r.scheme === "wss");
    expect(ws?.ok).toBe(false);
    expect(ws?.error).toMatch(/ECONNREFUSED|ECONNRESET|connect/i);
    expect(websocketBlocked(p)).toBe(true);
  });
});
