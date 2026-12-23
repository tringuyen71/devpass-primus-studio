import { describe, expect, it } from "vitest";
import { keccak256, recoverMessageAddress, toBytes, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { PrimusZKTLS } from "@primuslabs/zktls-js-sdk";
import { CapabilityUnavailableError, DEFAULT_PRIMUS_APP_ID, LIMITS, describeConfig, getCapabilities, liveCapabilities, readEnv } from "@/lib/config";
import { parseEnvText } from "@/lib/env-file";
import { checkAttestation, buildAdditionParams, expectedRecipient } from "@/lib/primus/attestation";
import { BackendAttestationError, GITHUB_FIELDS, buildGithubAttestationRequest, probeCoreRuntime, redact, runBackendAttestation, type CoreSdk, type CoreSdkLoader } from "@/lib/primus/core-sdk";
import { createLiveProvider } from "@/lib/providers/live";
import { startAttestation, submitAttestation, verifyAttestation } from "@/lib/services/attestations";
import type { Challenge, PrimusAttestation } from "@/lib/types";
import { FULL_LIVE_ENV, NOW, attestor, fakeLiveProvider, liveCtx, livePayload, signPayload } from "./helpers";

const SECRET_KEY = generatePrivateKey();
const challenge: Challenge = { id: "chal_abcdef0123", mode: "live", username: "octo-live", nonce: "ab".repeat(16), issuedAt: NOW.toISOString(), expiresAt: NOW.toISOString(), usedAt: null };

describe("Primus configuration (backend path is primary)", () => {
  it("defaults the public Application ID and lets env override it", () => {
    expect(readEnv({}).primusAppId).toBe(DEFAULT_PRIMUS_APP_ID);
    expect(readEnv({}).primusAppIdSource).toBe("default");
    const o = readEnv({ PRIMUS_APP_ID: "0xother" });
    expect(o.primusAppId).toBe("0xother");
    expect(o.primusAppIdSource).toBe("env");
  });

  it("backend attestation needs only the secret: the template is optional", () => {
    expect(liveCapabilities(readEnv({})).zktlsAttestation.missingEnv).toEqual(["PRIMUS_APP_SECRET"]);
    expect(liveCapabilities(readEnv({ PRIMUS_GITHUB_TEMPLATE_ID: "tpl" })).zktlsAttestation.missingEnv).toEqual(["PRIMUS_APP_SECRET"]);
    const ready = liveCapabilities(readEnv({ PRIMUS_APP_SECRET: SECRET_KEY }));
    expect(ready.zktlsAttestation.available).toBe(true);
    expect(ready.zktlsAttestation.missingEnv).toEqual([]);
    expect(ready.dvc.available).toBe(false);
    expect(ready.passportIssuance.available).toBe(false);
    expect(ready.passportIssuance.missingEnv).not.toContain("PRIMUS_GITHUB_TEMPLATE_ID");
  });

  it("reports both paths separately", () => {
    const none = describeConfig(readEnv({})).primus.paths;
    expect(none.backend).toEqual({ ready: false, missingEnv: ["PRIMUS_APP_SECRET"] });
    expect(none.extension).toEqual({ ready: false, missingEnv: ["PRIMUS_APP_SECRET", "PRIMUS_GITHUB_TEMPLATE_ID"] });
    const sec = describeConfig(readEnv({ PRIMUS_APP_SECRET: SECRET_KEY })).primus.paths;
    expect(sec.backend.ready).toBe(true);
    expect(sec.extension).toEqual({ ready: false, missingEnv: ["PRIMUS_GITHUB_TEMPLATE_ID"] });
    expect(describeConfig(readEnv({ PRIMUS_APP_SECRET: SECRET_KEY, PRIMUS_GITHUB_TEMPLATE_ID: "t" })).primus.paths.extension.ready).toBe(true);
    expect(getCapabilities(readEnv({ PRIMUS_APP_SECRET: SECRET_KEY })).liveAttestationReady).toBe(true);
    expect(getCapabilities(readEnv({})).liveAttestationReady).toBe(false);
  });

  it("never leaks the secret, template, endpoints or token through the capabilities payload", () => {
    const env = readEnv({ PRIMUS_APP_SECRET: SECRET_KEY, PRIMUS_GITHUB_TEMPLATE_ID: "tpl-private-123", GITHUB_TOKEN: "ghp_secret", PRIMUS_DVC_ENDPOINT: "https://dvc.internal.example/x", PRIMUS_DVC_PROGRAM_ID: "prog-9", PRIMUS_VERIFIER_ENDPOINT: "https://v.internal.example" });
    const json = JSON.stringify(getCapabilities(env));
    for (const leaked of [SECRET_KEY, SECRET_KEY.slice(2), "tpl-private-123", "ghp_secret", "dvc.internal.example", "prog-9", "v.internal.example"]) expect(json).not.toContain(leaked);
    const c = describeConfig(env);
    expect(c.primus.appSecretPresent).toBe(true);
    expect(c.dvc.configured).toBe(true);
    expect(c.primus.appId.masked).toBe("0xaccbf0…7cf9");
  });

  it("strips quotes around the secret and parses a workspace .env safely", () => {
    expect(readEnv({ PRIMUS_APP_SECRET: `"${SECRET_KEY}"` }).primusAppSecret).toBe(SECRET_KEY);
    const parsed = parseEnvText(`# c\nexport PRIMUS_APP_SECRET="abc123"\nPRIMUS_APP_ID=0xid # note\nBAD LINE\nOTHER='x y'\n`);
    expect(parsed).toEqual({ PRIMUS_APP_SECRET: "abc123", PRIMUS_APP_ID: "0xid", OTHER: "x y" });
  });
});

describe("backend zkTLS request", () => {
  it("attests the public GitHub user endpoint and reveals exactly the five fields", () => {
    const { request, responseResolves } = buildGithubAttestationRequest("octo-live");
    expect(request.url).toBe("https://api.github.com/users/octo-live");
    expect(request.method).toBe("GET");
    expect(request.header["User-Agent"]).toBeTruthy();
    expect(JSON.stringify(request)).not.toMatch(/authorization|bearer/i);
    expect(responseResolves.map((r) => r.keyName)).toEqual([...GITHUB_FIELDS]);
    expect(GITHUB_FIELDS).toEqual(["login", "id", "created_at", "public_repos", "followers"]);
    expect(responseResolves.every((r) => r.parseType === "json" && r.parsePath === `$.${r.keyName}`)).toBe(true);
  });
});

/** A fake core SDK that records calls and returns whatever `attest` returns. */
function fakeCore(attest: (args: { userAddress: string; additionParams: string }) => Promise<unknown>) {
  const calls: string[] = [];
  const seen: { init?: unknown[]; gen?: unknown[] } = {};
  const loader: CoreSdkLoader = async () => ({
    PrimusCoreTLS: class implements CoreSdk {
      async init(...a: unknown[]) {
        calls.push("init");
        seen.init = a;
        return true;
      }
      generateRequestParams(request: unknown, resolves: unknown, opts: { userAddress: string; additionParams?: string }) {
        seen.gen = [request, resolves, opts];
        return { toJsonString: () => "{}", __opts: opts } as never;
      }
      async startAttestation(input: unknown) {
        calls.push("start");
        const o = (input as { __opts: { userAddress: string; additionParams: string } }).__opts;
        return attest(o);
      }
      verifyAttestation() {
        return true;
      }
      async close() {
        calls.push("close");
      }
    },
  });
  return { loader, calls, seen };
}

describe("core SDK adapter", () => {
  it("initialises with appId and secret, binds recipient and nonce, and returns a schema-valid attestation", async () => {
    const recipient = expectedRecipient(challenge.id, "octo-live");
    const additionParams = buildAdditionParams(challenge.nonce, challenge.id);
    const profile = fakeLiveProvider().profile;
    const core = fakeCore(async () => signPayload(livePayload(challenge, profile)));
    const att = await runBackendAttestation({ loader: core.loader, appId: "0xapp", appSecret: SECRET_KEY, username: "octo-live", recipient, additionParams });
    expect(core.seen.init).toEqual(["0xapp", SECRET_KEY, "wasm"]);
    const [req, , opts] = core.seen.gen as [{ url: string }, unknown, { userAddress: string; additionParams: string }];
    expect(req.url).toBe("https://api.github.com/users/octo-live");
    expect(opts.userAddress).toBe(recipient);
    expect(JSON.parse(opts.additionParams)).toMatchObject({ nonce: challenge.nonce, challengeId: challenge.id });
    expect(core.calls).toEqual(["init", "start", "close"]);
    expect(att.signatures).toHaveLength(1);
  });

  it("rejects an unexpected attestation shape instead of storing it", async () => {
    const core = fakeCore(async () => ({ hello: "world" }));
    await expect(runBackendAttestation({ loader: core.loader, appId: "a", appSecret: SECRET_KEY, username: "x", recipient: "0x" + "1".repeat(40), additionParams: "{}" })).rejects.toMatchObject({ code: "bad_shape" });
  });

  it("redacts the secret from SDK errors and keeps the SDK error code", async () => {
    const core = fakeCore(async () => {
      throw Object.assign(new Error(`bad key ${SECRET_KEY} and ${SECRET_KEY.slice(2)}`), { code: "-1002002" });
    });
    const err = await runBackendAttestation({ loader: core.loader, appId: "a", appSecret: SECRET_KEY, username: "x", recipient: "0x" + "1".repeat(40), additionParams: "{}" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BackendAttestationError);
    expect((err as BackendAttestationError).code).toBe("-1002002");
    expect((err as Error).message).not.toContain(SECRET_KEY.slice(2));
    expect(redact(`k=${SECRET_KEY}`, [SECRET_KEY])).toBe("k=[redacted]");
  });

  it("runs attestations one at a time (the SDK allows one per process)", async () => {
    const order: string[] = [];
    const slow = fakeCore(async () => {
      order.push("a-start");
      await new Promise((r) => setTimeout(r, 30));
      order.push("a-end");
      return signPayload(livePayload(challenge, fakeLiveProvider().profile));
    });
    const quick = fakeCore(async () => {
      order.push("b-start");
      return signPayload(livePayload(challenge, fakeLiveProvider().profile));
    });
    const base = { appId: "a", appSecret: SECRET_KEY, username: "octo-live", recipient: expectedRecipient(challenge.id, "octo-live"), additionParams: "{}" };
    await Promise.all([runBackendAttestation({ ...base, loader: slow.loader }), runBackendAttestation({ ...base, loader: quick.loader })]);
    expect(order).toEqual(["a-start", "a-end", "b-start"]);
  });

  it("the runtime probe reports a load failure exactly, without faking success", async () => {
    const broken: CoreSdkLoader = async () => {
      throw new Error("Cannot find module '@primuslabs/zktls-core-sdk'");
    };
    const probe = await probeCoreRuntime("0xapp", broken);
    expect(probe.ok).toBe(false);
    expect(probe.nodesReachable).toBe(false);
    expect(probe.error).toContain("Cannot find module");
  });
});

describe("Live backend path end to end (fake Primus, real verification)", () => {
  const env = { ...FULL_LIVE_ENV, primusAppSecret: SECRET_KEY, primusTemplateId: null };

  function ctxWith(core: ReturnType<typeof fakeCore>) {
    const profile = fakeLiveProvider().profile;
    const live = createLiveProvider(env, { loadCoreSdk: core.loader });
    return { ctx: { ...liveCtx({ ...live, getGitHubProfile: async () => profile }), env }, profile };
  }

  /** The fake attestor signs what the SDK was asked for, so nonce and recipient come from the real request path. */
  function honestCore(profile: ReturnType<typeof fakeLiveProvider>["profile"], mutate: (p: PrimusAttestation) => PrimusAttestation = (p) => p) {
    return fakeCore(async ({ userAddress, additionParams }) => {
      const { nonce, challengeId } = JSON.parse(additionParams) as { nonce: string; challengeId: string };
      const chal = { ...challenge, id: challengeId, nonce };
      const base = livePayload(chal, profile, { recipient: userAddress, data: JSON.stringify({ login: profile.username, id: String(profile.githubId), created_at: profile.createdAt, public_repos: 3, followers: 9 }) });
      return signPayload(mutate(base));
    });
  }

  it("starts pending, settles to received, and only then verifies server-side", async () => {
    const profile = fakeLiveProvider().profile;
    const core = honestCore(profile);
    const { ctx } = ctxWith(core);
    const res = await startAttestation(ctx, "octo-live");
    expect(res.attestation.method).toBe("backend");
    expect(res.attestation.status).toBe("pending");
    expect(res.signedRequest).toBeNull();
    await expect(verifyAttestation(ctx, res.attestation.id)).rejects.toMatchObject({ code: "invalid_state" });
    await res.backgroundTask;
    expect(res.attestation.status).toBe("received");
    const out = await verifyAttestation(ctx, res.attestation.id);
    expect(out.attestation.status).toBe("verified");
    expect(out.attestation.simulated).toBe(false);
    expect(out.checks.every((c) => c.passed)).toBe(true);
    expect(out.attestation.attestedFields).toMatchObject({ login: "octo-live", public_repos: 3, followers: 9 });
  });

  it("marks the attestation failed with a sanitized reason when Primus fails", async () => {
    const core = fakeCore(async () => {
      throw Object.assign(new Error(`Invalid app secret ${SECRET_KEY}`), { code: "-1002002" });
    });
    const { ctx } = ctxWith(core);
    const res = await startAttestation(ctx, "octo-live");
    await res.backgroundTask;
    expect(res.attestation.status).toBe("failed");
    expect(res.attestation.failureReason).not.toContain(SECRET_KEY.slice(2));
    await expect(verifyAttestation(ctx, res.attestation.id)).rejects.toMatchObject({ code: "invalid_state" });
    expect(JSON.stringify(ctx.store.audit)).not.toContain(SECRET_KEY.slice(2));
  });

  it("rejects an attestation about another account returned by the backend", async () => {
    const profile = fakeLiveProvider().profile;
    const core = honestCore(profile, (p) => ({ ...p, data: JSON.stringify({ login: "someone-else", id: 1 }) }));
    const { ctx } = ctxWith(core);
    const res = await startAttestation(ctx, "octo-live");
    await res.backgroundTask;
    const out = await verifyAttestation(ctx, res.attestation.id);
    expect(out.attestation.status).toBe("rejected");
    expect(out.checks.find((c) => c.id === "subject_login")?.passed).toBe(false);
  });

  it("rejects a replayed backend attestation (same signature, new challenge)", async () => {
    const profile = fakeLiveProvider().profile;
    const first = honestCore(profile);
    const { ctx } = ctxWith(first);
    const a = await startAttestation(ctx, "octo-live");
    await a.backgroundTask;
    await verifyAttestation(ctx, a.attestation.id);
    const stored = ctx.store.payloads.get(a.attestation.id)!;
    const replay = fakeCore(async () => stored);
    const live = createLiveProvider(env, { loadCoreSdk: replay.loader });
    const ctx2 = { ...ctx, provider: { ...live, getGitHubProfile: async () => profile } };
    const b = await startAttestation(ctx2, "octo-live");
    await b.backgroundTask;
    const out = await verifyAttestation(ctx2, b.attestation.id);
    expect(out.attestation.status).toBe("rejected");
    expect(out.checks.find((c) => c.id === "replay")?.passed).toBe(false);
    expect(out.checks.find((c) => c.id === "nonce")?.passed).toBe(false);
  });

  it("backend attestations cannot be overwritten by a pasted attestation", async () => {
    const profile = fakeLiveProvider().profile;
    const { ctx } = ctxWith(honestCore(profile));
    const res = await startAttestation(ctx, "octo-live");
    const pasted = await signPayload(livePayload(res.challenge, profile));
    expect(() => submitAttestation(ctx, res.attestation.id, pasted)).toThrow(/produced by the Primus backend/);
    await res.backgroundTask;
  });

  it("without the secret the service refuses and creates nothing, naming PRIMUS_APP_SECRET", async () => {
    const ctx = { ...liveCtx(fakeLiveProvider()), env: readEnv({}) };
    const err = await startAttestation(ctx, "octo-live").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CapabilityUnavailableError);
    expect((err as CapabilityUnavailableError).missingEnv).toEqual(["PRIMUS_APP_SECRET"]);
    expect(ctx.store.attestations.size).toBe(0);
  });

  it("the extension path still needs the template and names PRIMUS_GITHUB_TEMPLATE_ID", async () => {
    const ctx = { ...liveCtx(createLiveProvider(readEnv({ PRIMUS_APP_SECRET: SECRET_KEY }))), env: readEnv({ PRIMUS_APP_SECRET: SECRET_KEY }) };
    const live = createLiveProvider(ctx.env);
    const err = await startAttestation({ ...ctx, provider: { ...live, getGitHubProfile: async () => fakeLiveProvider().profile } }, "octo-live", "extension").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CapabilityUnavailableError);
    expect((err as CapabilityUnavailableError).missingEnv).toEqual(["PRIMUS_GITHUB_TEMPLATE_ID"]);
  });
});

describe("optional extension path with the real js SDK", () => {
  const env = readEnv({ PRIMUS_APP_SECRET: SECRET_KEY, PRIMUS_GITHUB_TEMPLATE_ID: "tpl-1" });

  it("returns a request signed by the app secret and bound to the challenge", async () => {
    const res = await createLiveProvider(env).requestAttestation({ challenge, username: "octo-live", profile: fakeLiveProvider().profile, now: NOW });
    expect(res.appId).toBe(DEFAULT_PRIMUS_APP_ID);
    const signed = JSON.parse(res.signedRequest!) as { attRequest: Record<string, unknown>; appSignature: Hex };
    expect(signed.attRequest.attTemplateID).toBe("tpl-1");
    expect(JSON.parse(signed.attRequest.additionParams as string)).toMatchObject({ nonce: challenge.nonce, challengeId: challenge.id });
    const recovered = await recoverMessageAddress({ message: keccak256(toBytes(JSON.stringify(signed.attRequest))), signature: signed.appSignature });
    expect(recovered).toBe(privateKeyToAccount(SECRET_KEY).address);
    expect(res.signedRequest).not.toContain(SECRET_KEY.slice(2));
  });

  it("an invalid secret yields capability_unavailable naming PRIMUS_APP_SECRET, without echoing it", async () => {
    const bad = readEnv({ PRIMUS_APP_SECRET: "not-a-key-zzz", PRIMUS_GITHUB_TEMPLATE_ID: "tpl-1" });
    const err = await createLiveProvider(bad).requestAttestation({ challenge, username: "octo-live", profile: fakeLiveProvider().profile, now: NOW }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CapabilityUnavailableError);
    expect((err as CapabilityUnavailableError).missingEnv).toEqual(["PRIMUS_APP_SECRET"]);
    expect((err as Error).message).not.toContain("not-a-key-zzz");
  });
});

describe("attestation verification parity with the SDKs", () => {
  it("our encoding and signer recovery agree with PrimusZKTLS.verifyAttestation", async () => {
    const payload = await signPayload(livePayload(challenge, fakeLiveProvider().profile));
    const sdk = new PrimusZKTLS();
    (sdk as unknown as { _padoAddress: string })._padoAddress = attestor.address;
    expect(sdk.verifyAttestation(payload as Parameters<PrimusZKTLS["verifyAttestation"]>[0])).toBe(true);
    expect(sdk.verifyAttestation({ ...payload, data: payload.data + " " } as Parameters<PrimusZKTLS["verifyAttestation"]>[0])).toBe(false);
  });

  it("our encoding is byte-identical to the core SDK's own encodeAttestation", async () => {
    const core = (await import("@primuslabs/zktls-core-sdk/dist/utils.js")) as unknown as { encodeAttestation: (a: unknown) => string };
    const { encodeAttestation } = await import("@/lib/primus/attestation");
    const payload = await signPayload(livePayload(challenge, fakeLiveProvider().profile));
    expect(encodeAttestation(payload)).toBe(core.encodeAttestation(payload));
  });

  const provider = fakeLiveProvider();
  async function run(over: Parameters<typeof livePayload>[2]) {
    const ctx = liveCtx(provider);
    const r = await startAttestation(ctx, "octo-live", "extension");
    submitAttestation(ctx, r.attestation.id, await signPayload(livePayload(r.challenge, provider.profile, over)));
    return verifyAttestation(ctx, r.attestation.id);
  }

  it("accepts the authenticated /user endpoint when login and id match", async () => {
    expect((await run({ request: { url: "https://api.github.com/user", header: "{}", method: "GET", body: "" } })).attestation.status).toBe("verified");
  });

  it("rejects an attested created_at that differs from GitHub, accepts a matching one", async () => {
    const bad = await run({ data: JSON.stringify({ login: provider.profile.username, id: provider.profile.githubId, created_at: "2001-01-01T00:00:00Z" }) });
    expect(bad.attestation.status).toBe("rejected");
    expect(bad.checks.find((c) => c.id === "subject_created")?.passed).toBe(false);
    const good = await run({ data: JSON.stringify({ login: provider.profile.username, id: provider.profile.githubId, created_at: provider.profile.createdAt }) });
    expect(good.attestation.status).toBe("verified");
  });

  it("direct policy check rejects a future-dated attestation", async () => {
    const att = await signPayload(livePayload(challenge, provider.profile, {}, NOW.getTime() + 60 * 60 * 1000));
    const r = await checkAttestation(att, { mode: "live", attestorAddress: FULL_LIVE_ENV.attestorAddress, now: NOW, maxAgeMs: LIMITS.attestationMaxAgeMs, clockSkewMs: LIMITS.clockSkewMs, expected: { username: "octo-live", githubId: provider.profile.githubId, nonce: challenge.nonce, challengeId: challenge.id, usedSignatureHashes: new Set() } });
    expect(r.checks.find((c) => c.id === "freshness")?.passed).toBe(false);
  });
});

describe("serverless (inline) execution", () => {
  const secretEnv = { PRIMUS_APP_SECRET: SECRET_KEY };

  it("defaults to inline on serverless hosts and background elsewhere, with an override", () => {
    expect(readEnv({}).attestationExecution).toBe("background");
    expect(readEnv({ NETLIFY: "true" }).attestationExecution).toBe("inline");
    expect(readEnv({ AWS_LAMBDA_FUNCTION_NAME: "x" }).attestationExecution).toBe("inline");
    expect(readEnv({ NETLIFY: "true", DEVPASS_ATTESTATION_EXECUTION: "background" }).attestationExecution).toBe("background");
    expect(readEnv({ DEVPASS_ATTESTATION_EXECUTION: "inline" }).attestationExecution).toBe("inline");
    expect(readEnv({}).attestationInlineBudgetMs).toBe(50_000);
    expect(readEnv({ DEVPASS_ATTESTATION_BUDGET_MS: "999999" }).attestationInlineBudgetMs).toBe(55_000);
    expect(readEnv({ DEVPASS_ATTESTATION_BUDGET_MS: "10" }).attestationInlineBudgetMs).toBe(8_000);
    expect(describeConfig(readEnv({ NETLIFY: "true" })).runtime).toEqual({ attestationExecution: "inline", inlineBudgetSeconds: 50, attestationMode: "auto" });
  });

  function inlineCtx(provider: ReturnType<typeof fakeLiveProvider>, extra: Record<string, string> = {}) {
    const env = readEnv({ ...secretEnv, PRIMUS_ATTESTOR_ADDRESS: attestor.address, NETLIFY: "true", ...extra });
    return { ...liveCtx(provider), env };
  }

  it("waits for the session, verifies it server-side and answers with the checks", async () => {
    const p = fakeLiveProvider();
    const res = await startAttestation(inlineCtx(p), "octo-live");
    expect(res.backgroundTask).toBeNull();
    expect(res.attestation.status).toBe("verified");
    expect(res.attestation.simulated).toBe(false);
    expect(res.checks?.length).toBeGreaterThan(5);
    expect(res.checks?.every((c) => c.passed)).toBe(true);
  });

  it("reports a failed session without verifying anything", async () => {
    const p = { ...fakeLiveProvider(), runBackendAttestation: async () => { throw new Error("Attestation timed out."); } };
    const res = await startAttestation(inlineCtx(p), "octo-live");
    expect(res.attestation.status).toBe("failed");
    expect(res.attestation.failureReason).toContain("timed out");
    expect(res.checks).toBeNull();
  });

  it("gives up honestly at the serverless budget and ignores a late result", async () => {
    const base = fakeLiveProvider();
    let release: () => void = () => undefined;
    const p = { ...base, runBackendAttestation: (c: Parameters<typeof base.runBackendAttestation>[0]) => new Promise<PrimusAttestation>((resolve) => { release = () => resolve(signPayload(livePayload(c.challenge, base.profile))); }) };
    const res = await startAttestation(inlineCtx(p, { DEVPASS_ATTESTATION_BUDGET_MS: "8000" }), "octo-live");
    expect(res.attestation.status).toBe("failed");
    expect(res.attestation.failureReason).toContain("serverless request");
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect(res.attestation.status).toBe("failed");
  }, 15_000);
});
