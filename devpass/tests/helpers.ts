import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { readEnv } from "@/lib/config";
import { seededProfile } from "@/lib/demo-data";
import { buildAdditionParams, encodeAttestation, expectedRecipient } from "@/lib/primus/attestation";
import { runGuest } from "@/lib/providers/guest";
import type { PrimusProvider } from "@/lib/providers/types";
import { demoProvider } from "@/lib/providers/demo";
import { sha256Hex } from "@/lib/crypto";
import { resetStore } from "@/lib/store";
import type { Ctx } from "@/lib/services/common";
import type { AppMode, Challenge, GitHubProfile, PrimusAttestation } from "@/lib/types";
import type { Hex } from "viem";

export const NOW = new Date("2026-12-23T12:00:00.000Z");

export const attestor = privateKeyToAccount(generatePrivateKey());

export const FULL_LIVE_ENV = readEnv({
  GITHUB_TOKEN: "t",
  PRIMUS_APP_ID: "app",
  PRIMUS_APP_SECRET: "0x" + "11".repeat(32),
  PRIMUS_GITHUB_TEMPLATE_ID: "tpl",
  PRIMUS_DVC_ENDPOINT: "http://dvc.invalid",
  PRIMUS_DVC_PROGRAM_ID: "prog",
  PRIMUS_VERIFIER_ENDPOINT: "http://verifier.invalid",
  PRIMUS_ATTESTOR_ADDRESS: attestor.address,
});

export function demoCtx(now = NOW): Ctx {
  return { mode: "demo", now, store: resetStore(), env: readEnv({}), provider: demoProvider };
}

export function livePayload(
  chal: Challenge,
  profile: GitHubProfile,
  over: Partial<PrimusAttestation> = {},
  timestamp = NOW.getTime() - 60_000,
): PrimusAttestation {
  const base: PrimusAttestation = {
    recipient: expectedRecipient(chal.id, profile.username),
    request: { url: `https://api.github.com/users/${profile.username}`, header: "{}", method: "GET", body: "" },
    reponseResolve: [{ keyName: "login", parseType: "json", parsePath: "$.login" }],
    data: JSON.stringify({ login: profile.username, id: profile.githubId }),
    attConditions: "[]",
    timestamp,
    additionParams: buildAdditionParams(chal.nonce, chal.id),
    attestors: [{ attestorAddr: attestor.address, url: "https://attestor.invalid" }],
    signatures: [],
    ...over,
  };
  return base;
}

export async function signPayload(att: PrimusAttestation): Promise<PrimusAttestation> {
  const signature = await attestor.sign({ hash: encodeAttestation(att) as Hex });
  return { ...att, signatures: [signature] };
}

/** Controllable Live provider. No network. */
export function fakeLiveProvider(opts: { forgeScore?: boolean } = {}): PrimusProvider & { profile: GitHubProfile } {
  const profile: GitHubProfile = { ...seededProfile("octo-live", NOW), source: "github-api", notes: [] };
  const p: PrimusProvider & { profile: GitHubProfile } = {
    mode: "live",
    profile,
    getGitHubProfile: async () => profile,
    runBackendAttestation: async ({ challenge, onDiagnostics }) => {
      onDiagnostics?.({ coldStart: false, phases: [{ name: "attest", ms: 12 }], totalMs: 12, failedPhase: null, instanceUptimeSec: 1, node: process.version });
      return signPayload(livePayload(challenge, profile));
    },
    requestAttestation: async () => ({ attestation: null, signedRequest: "{}", appId: "app", instructions: "run zkTLS" }),
    submitDvcTask: async () => ({ taskId: "task-1", status: "queued", programId: "prog" }),
    pollDvcTask: async () => ({ status: "done", proofFixture: JSON.stringify({ proof: "x" }), resultText: "ok", error: null }),
    verifyProof: async ({ proofFixture }) => ({
      valid: true,
      publicOutputs: null,
      detail: `ok ${sha256Hex(proofFixture).slice(0, 6)}`,
    }),
  };
  void opts;
  return p;
}

export function liveCtx(provider: PrimusProvider, now = NOW): Ctx {
  return { mode: "live" as AppMode, now, store: resetStore(), env: FULL_LIVE_ENV, provider };
}

export { runGuest };
