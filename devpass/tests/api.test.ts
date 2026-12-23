import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { resetStore } from "@/lib/store";
import { GET as health } from "@/app/api/health/route";
import { GET as capabilities } from "@/app/api/capabilities/route";
import { POST as postAtt } from "@/app/api/attestations/route";
import { POST as verifyAtt } from "@/app/api/attestations/[id]/verify/route";
import { POST as postProof } from "@/app/api/proofs/route";
import { POST as verifyProofRoute } from "@/app/api/proofs/[id]/verify/route";
import { POST as postPassport, GET as listPassports } from "@/app/api/passports/route";
import { GET as getPassport } from "@/app/api/passports/[id]/route";
import { GET as publicVerify, POST as publicVerifyPost } from "@/app/api/verify/route";
import { GET as github } from "@/app/api/github/[username]/route";

const H = { "content-type": "application/json", "x-devpass-csrf": "1" };
const none = { params: Promise.resolve({}) };
const withId = (id: string) => ({ params: Promise.resolve({ id }) });

function req(url: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  return new NextRequest(`http://localhost:5173${url}`, {
    method: init.method ?? "GET",
    headers: init.headers ?? {},
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}
const post = (url: string, body: unknown, headers: Record<string, string> = H) => req(url, { method: "POST", body, headers });

beforeEach(() => {
  resetStore();
});

describe("envelope and validation", () => {
  it("health responds ok", async () => {
    const res = await health(req("/api/health"), none);
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("ok");
  });

  it("capabilities expose env names but no values and Live is unconfigured", async () => {
    const body = await (await capabilities(req("/api/capabilities"), none)).json();
    expect(body.liveConfigured).toBe(false);
    expect(body.live.zktlsAttestation.available).toBe(false);
    expect(body.live.zktlsAttestation.missingEnv).toContain("PRIMUS_APP_SECRET");
    expect(body.demo.zktlsAttestation.available).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/0x[0-9a-f]{64}/i);
    expect(body.config.primus.appId).toEqual({ configured: true, masked: "0xaccbf0…7cf9", source: "default" });
    expect(body.config.primus.appSecretPresent).toBe(false);
    expect(body.config.primus.templatePresent).toBe(false);
    expect(body.config.dvc.configured).toBe(false);
    expect(body.liveAttestationReady).toBe(false);
    expect(body.mode).toBe("demo");
    expect(body.active.zktlsAttestation.available).toBe(true);
  });

  it("capabilities can be read for the Live view", async () => {
    const body = await (await capabilities(req("/api/capabilities?mode=live"), none)).json();
    expect(body.mode).toBe("live");
    expect(body.active.zktlsAttestation.available).toBe(false);
    expect(body.active.zktlsAttestation.missingEnv).toEqual(["PRIMUS_APP_SECRET"]);
    const bad = await capabilities(req("/api/capabilities?mode=nope"), none);
    expect(bad.status).toBe(400);
  });

  it("rejects a mutation without the CSRF header", async () => {
    const res = await postAtt(post("/api/attestations", { mode: "demo", username: "octo" }, { "content-type": "application/json" }), none);
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("csrf_rejected");
  });

  it("rejects non-JSON content types", async () => {
    const res = await postAtt(post("/api/attestations", {}, { "content-type": "text/plain", "x-devpass-csrf": "1" }), none);
    expect(res.status).toBe(415);
  });

  it("rejects a cross-origin Origin header", async () => {
    const res = await postAtt(post("/api/attestations", { mode: "demo", username: "octo" }, { ...H, origin: "https://evil.example", host: "localhost:5173" }), none);
    expect(res.status).toBe(403);
  });

  it("validates input with the standard error envelope", async () => {
    const bad = await postAtt(post("/api/attestations", { mode: "weird", username: "octo" }), none);
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe("validation_error");
    const user = await postAtt(post("/api/attestations", { mode: "demo", username: "bad name!" }), none);
    expect(user.status).toBe(400);
    expect((await user.json()).error.code).toBe("invalid_username");
    const json = await postAtt(new NextRequest("http://localhost:5173/api/attestations", { method: "POST", headers: H, body: "{nope" }), none);
    expect((await json.json()).error.code).toBe("invalid_json");
  });

  it("Live mode without config returns 503 capability_unavailable with env names", async () => {
    const res = await postAtt(post("/api/attestations", { mode: "live", username: "octo" }), none);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error.code).toBe("capability_unavailable");
    expect(body.error.missingEnv).toEqual(["PRIMUS_APP_SECRET"]);
  });

  it("unknown ids return 404 and malformed ids 400", async () => {
    expect((await getPassport(req("/x"), withId("demo_pp_deadbeef00"))).status).toBe(404);
    const res = await getPassport(req("/x"), withId("bad id!"));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_id");
  });

  it("GET /api/github returns clearly marked seeded data in Demo and validates usernames", async () => {
    const ok = await github(req("/api/github/octo-demo?mode=demo"), { params: Promise.resolve({ username: "octo-demo" }) });
    const body = await ok.json();
    expect(body.simulated).toBe(true);
    expect(body.profile.source).toBe("demo-seed");
    expect(body.score.total).toBeGreaterThanOrEqual(0);
    const bad = await github(req("/api/github/-bad"), { params: Promise.resolve({ username: "-bad" }) });
    expect(bad.status).toBe(400);
  });

  it("public verify is rate limited", async () => {
    let last = 200;
    for (let i = 0; i < 35; i++) last = (await publicVerify(req("/api/verify?id=pp_doesnotexist"), none)).status;
    expect(last).toBe(429);
  });
});

describe("Demo pipeline over HTTP handlers", () => {
  it("runs end to end and ignores client-supplied verified/score fields", async () => {
    const a = await (await postAtt(post("/api/attestations", { mode: "demo", username: "octo-demo" }), none)).json();
    const attId = a.attestation.id as string;
    expect(attId.startsWith("sim_")).toBe(true);
    expect(a.attestation.profile).toBeUndefined();

    const premature = await postProof(post("/api/proofs", { mode: "demo", attestationId: attId }), none);
    expect(premature.status).toBe(409);

    const v = await (await verifyAtt(post(`/api/attestations/${attId}/verify`, {}), withId(attId))).json();
    expect(v.attestation.status).toBe("verified");

    const p = await (await postProof(post("/api/proofs", { mode: "demo", attestationId: attId }), none)).json();
    const proofId = p.proof.id as string;

    const early = await postPassport(post("/api/passports", { mode: "demo", proofId, verified: true, score: 1000 }), none);
    expect(early.status).toBe(409);
    expect((await early.json()).error.code).toBe("proof_not_verified");

    const pv = await (await verifyProofRoute(post(`/api/proofs/${proofId}/verify`, {}), withId(proofId))).json();
    expect(pv.proof.status).toBe("verified");

    const pp = await (await postPassport(post("/api/passports", { mode: "demo", proofId, score: 1000, tier: "elite" }), none)).json();
    expect(pp.passport.score).not.toBe(1000);
    expect(pp.passport.simulated).toBe(true);

    const dup = await postPassport(post("/api/passports", { mode: "demo", proofId }), none);
    expect(dup.status).toBe(409);

    const ver = await (await publicVerifyPost(post("/api/verify", { id: pp.passport.id }), none)).json();
    expect(ver.result.outcome).toBe("valid_simulated");
    const ver2 = await (await publicVerify(req(`/api/verify?id=${pp.passport.id}`), none)).json();
    expect(ver2.result.kind).toBe("passport");

    const list = await (await listPassports(req("/api/passports?mode=demo&subject=octo-demo"), none)).json();
    expect(list.passports).toHaveLength(1);
    // Inputs are redacted unless the holder opted in.
    expect(list.passports[0].breakdown.categories[0].components[0].input).toBeNull();
  });
});
