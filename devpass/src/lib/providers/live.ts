/**
 * LivePrimusProvider: real calls only, only when configured.
 *
 * Every method first asserts its capability. If it is not configured the
 * method throws CapabilityUnavailableError; there is NO fallback to demo data
 * and NO fabricated success.
 *
 * Confirmed against official sources:
 *  - PRIMARY, backend path: @primuslabs/zktls-core-sdk `PrimusCoreTLS` runs the
 *    zkTLS session on the server (see ../primus/core-sdk.ts). No template, no extension.
 *  - OPTIONAL, extension path: @primuslabs/zktls-js-sdk `PrimusZKTLS`:
 *    init(appId, appSecret), generateRequestParams(templateId, userAddress, options),
 *    sign(requestJson). The browser then calls startAttestation(signedRequest).
 *    Blocked for GitHub today: templates cannot capture GitHub fields.
 *  - DVC REST: primus-labs/DVC-Demo `dvc-client/src/prover_client.js` and
 *    `dvc-service/main.py`: POST /submitTask (form: program_id, attestation_data),
 *    GET /getResult?task_id= (status queued|running|done|error|paused,
 *    result, proof_fixture).
 *
 * NOT confirmed (adapter + TODO):
 *  - How a `proof_fixture` is verified. PRIMUS_VERIFIER_ENDPOINT follows a
 *    DevPass adapter contract (see ProofVerifierAdapter below). TODO: replace
 *    with the official verification path once confirmed from
 *    https://github.com/primus-labs/DVC-Demo (dvc-succinct-prover) and
 *    https://docs-test.padolabs.org/build/developer-hub.
 *  - The browser zkTLS session itself (extension + `startAttestation`) runs in
 *    the user's browser via https://github.com/primus-labs/zktls-js-sdk and is
 *    not bundled here. Paste its output into the Verification Center.
 */
import { CapabilityUnavailableError, describeConfig, readEnv, requireCapability, type ServerEnv } from "../config";
import { buildAdditionParams, expectedRecipient } from "../primus/attestation";
import { fetchGitHubProfile } from "./github";
import { runBackendAttestation, type CoreSdkLoader } from "../primus/core-sdk";
import type { DvcPollResult, DvcSubmitResult, PrimusProvider, ProofVerifyResult } from "./types";

/** DevPass adapter contract for proof verification (NOT an official Primus API). */
export interface ProofVerifierAdapter {
  /** POST {endpoint}/verify { proof, programId } -> { valid, publicOutputs } */
  verify(proofFixture: string, programId: string): Promise<ProofVerifyResult>;
}

async function jsonFetch(url: string, init: RequestInit): Promise<unknown> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000), cache: "no-store" });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (!res.ok) {
    const msg = body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : `HTTP ${res.status}`;
    throw new Error(`Upstream error: ${msg}`);
  }
  return body;
}

const trimSlash = (s: string) => s.replace(/\/+$/, "");

export function createLiveProvider(env: ServerEnv = readEnv(), deps: { loadCoreSdk?: CoreSdkLoader } = {}): PrimusProvider {
  return {
    mode: "live",

    async getGitHubProfile(username, now) {
      requireCapability("live", "github", env);
      return fetchGitHubProfile(username, now, { token: env.githubToken });
    },

    async runBackendAttestation({ challenge, username, timeoutMs, onDiagnostics }) {
      requireCapability("live", "zktlsAttestation", env);
      if (!env.primusAppId || !env.primusAppSecret) {
        throw new CapabilityUnavailableError("zktlsAttestation", "Primus app credentials are not configured.", describeConfig(env).primus.paths.backend.missingEnv);
      }
      return runBackendAttestation({
        loader: deps.loadCoreSdk,
        appId: env.primusAppId,
        appSecret: env.primusAppSecret,
        username,
        recipient: expectedRecipient(challenge.id, username),
        additionParams: buildAdditionParams(challenge.nonce, challenge.id),
        mode: env.attestationMode,
        timeoutMs,
        onDiagnostics,
      });
    },

    async requestAttestation({ challenge, username }) {
      // OPTIONAL extension path. Needs the secret AND a template created with the Primus extension.
      const ext = describeConfig(env).primus.paths.extension;
      if (!ext.ready) {
        throw new CapabilityUnavailableError("zktlsAttestation", `The browser-extension path needs ${ext.missingEnv.join(" and ")}.`, ext.missingEnv);
      }
      if (!env.primusAppId || !env.primusAppSecret || !env.primusTemplateId) {
        throw new CapabilityUnavailableError("zktlsAttestation", "Primus app credentials are not configured.", []);
      }
      // Real SDK, server side: with an appSecret in Node, init() needs no browser extension.
      // Docs: https://github.com/primus-labs/zktls-js-sdk  (init, generateRequestParams, sign).
      const { PrimusZKTLS } = await import("@primuslabs/zktls-js-sdk");
      const sdk = new PrimusZKTLS();
      let signedRequest: string;
      try {
        await sdk.init(env.primusAppId, env.primusAppSecret);
        const request = sdk.generateRequestParams(env.primusTemplateId, expectedRecipient(challenge.id, username), {
          additionParams: buildAdditionParams(challenge.nonce, challenge.id),
        });
        signedRequest = await sdk.sign(request.toJsonString());
      } catch {
        // Never surface SDK/ethers error text: it can echo key material.
        throw new CapabilityUnavailableError(
          "zktlsAttestation",
          "The Primus SDK could not sign the request. PRIMUS_APP_SECRET must be the Secret Key from the Primus console (a 0x-prefixed 32-byte hex key).",
          ["PRIMUS_APP_SECRET"],
        );
      }
      return {
        attestation: null,
        signedRequest,
        appId: env.primusAppId,
        instructions:
          "Start the zkTLS session in your browser with the Primus extension. The page passes this signed request to the Primus SDK, then submits the attestation it returns for server-side verification.",
      };
    },

    async submitDvcTask({ attestation }): Promise<DvcSubmitResult & { programId: string }> {
      requireCapability("live", "dvc", env);
      if (!env.dvcEndpoint || !env.dvcProgramId) throw new CapabilityUnavailableError("dvc", "DVC not configured.", []);
      const form = new FormData();
      form.append("program_id", env.dvcProgramId);
      form.append("attestation_data", JSON.stringify(attestation));
      const body = (await jsonFetch(`${trimSlash(env.dvcEndpoint)}/submitTask`, { method: "POST", body: form })) as {
        task_id?: string;
        status?: string;
      } | null;
      if (!body?.task_id) throw new Error("DVC service did not return a task_id.");
      return { taskId: String(body.task_id), status: normalizeStatus(body.status), programId: env.dvcProgramId };
    },

    async pollDvcTask({ taskId }): Promise<DvcPollResult> {
      requireCapability("live", "dvc", env);
      if (!env.dvcEndpoint) throw new CapabilityUnavailableError("dvc", "DVC not configured.", []);
      const body = (await jsonFetch(`${trimSlash(env.dvcEndpoint)}/getResult?task_id=${encodeURIComponent(taskId)}`, { method: "GET" })) as {
        status?: string;
        result?: string | null;
        proof_fixture?: string | null;
      } | null;
      const status = normalizeStatus(body?.status);
      const fixture = body?.proof_fixture && body.proof_fixture !== "{}" ? String(body.proof_fixture) : null;
      return {
        status,
        proofFixture: status === "done" ? fixture : null,
        resultText: body?.result ? String(body.result).slice(0, 2000) : null,
        error: status === "error" ? String(body?.result ?? "DVC task failed").slice(0, 500) : null,
      };
    },

    async verifyProof({ proofFixture, programId }): Promise<ProofVerifyResult> {
      requireCapability("live", "proofVerification", env);
      if (!env.verifierEndpoint) throw new CapabilityUnavailableError("proofVerification", "No verifier.", ["PRIMUS_VERIFIER_ENDPOINT"]);
      const body = (await jsonFetch(`${trimSlash(env.verifierEndpoint)}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proof: proofFixture, programId }),
      })) as { valid?: unknown; publicOutputs?: unknown } | null;
      const valid = body?.valid === true;
      return { valid, publicOutputs: body?.publicOutputs ?? null, detail: valid ? "Verifier accepted the proof." : "Verifier rejected the proof." };
    },
  };
}

function normalizeStatus(s: unknown): DvcSubmitResult["status"] {
  return s === "queued" || s === "running" || s === "done" || s === "error" || s === "paused" ? s : "queued";
}
