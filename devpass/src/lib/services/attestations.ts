import { LIMITS, requireCapability } from "../config";
import { newId } from "../crypto";
import { checkAttestation } from "../primus/attestation";
import { checkChallenge, consumeChallenge, issueChallenge } from "../security";
import type { Attestation, Challenge, PrimusAttestation, VerificationCheck } from "../types";
import { computeScore } from "../scoring";
import { evaluateEligibility } from "../credentials";
import { fail, log, type Ctx } from "./common";

export async function getProfileEvaluation(ctx: Ctx, username: string) {
  requireCapability(ctx.mode, "github", ctx.env);
  const profile = await ctx.provider.getGitHubProfile(username, ctx.now);
  const score = computeScore(profile, ctx.now);
  return { profile, score, eligibility: evaluateEligibility(profile, score, ctx.now) };
}

export interface StartAttestationResult {
  attestation: Attestation;
  challenge: Challenge;
  signedRequest: string | null;
  appId: string | null;
  instructions: string;
  /** Live backend path (background execution): resolves when the zkTLS session settles. Never rejects. */
  backgroundTask: Promise<void> | null;
  /** Live backend path (inline execution): the server-side checks run before answering. */
  checks: VerificationCheck[] | null;
}

export type StartMethod = "backend" | "extension";

/**
 * Issues a challenge, then:
 *  - Demo: a simulated attestation is created immediately.
 *  - Live "backend" (default, primary): the server runs the zkTLS session in the
 *    background with the Primus core SDK; the record stays `pending` until it settles.
 *  - Live "extension" (optional): returns a signed request for the browser SDK.
 */
export async function startAttestation(ctx: Ctx, username: string, method: StartMethod = "backend"): Promise<StartAttestationResult> {
  const startedAt = Date.now();
  try {
    requireCapability(ctx.mode, "zktlsAttestation", ctx.env);
    const profile = await ctx.provider.getGitHubProfile(username, ctx.now);
    const challenge = issueChallenge(ctx.mode, profile.username, ctx.now, ctx.store);
    const live = ctx.mode === "live";
    const useBackend = live && method === "backend";

    let req: Awaited<ReturnType<Ctx["provider"]["requestAttestation"]>> = {
      attestation: null,
      signedRequest: null,
      appId: null,
      instructions: "The Primus backend is running the zkTLS session for api.github.com. This usually takes 10 to 60 seconds.",
    };
    if (!useBackend) req = await ctx.provider.requestAttestation({ challenge, username: profile.username, profile, now: ctx.now });

    const att: Attestation = {
      id: newId("att", ctx.mode),
      mode: ctx.mode,
      simulated: !live,
      method: !live ? "simulated" : useBackend ? "backend" : "extension",
      status: req.attestation ? "received" : "pending",
      subject: { username: profile.username, githubId: profile.githubId },
      challengeId: challenge.id,
      nonce: challenge.nonce,
      issuedAt: challenge.issuedAt,
      expiresAt: challenge.expiresAt,
      attestedAt: req.attestation ? new Date(req.attestation.timestamp).toISOString() : null,
      dataHash: null,
      signatureHash: null,
      attestorAddress: null,
      attestedFields: null,
      verifiedAt: null,
      failureReason: null,
      profile,
      createdAt: ctx.now.toISOString(),
    };
    if (req.attestation) ctx.store.payloads.set(att.id, req.attestation);
    ctx.store.attestations.set(att.id, att);
    log(ctx, "attestation.request", true, att.id, `subject=${att.subject.username} method=${att.method}`);

    const inline = useBackend && ctx.env.attestationExecution === "inline";
    let checks: VerificationCheck[] | null = null;
    let backgroundTask: Promise<void> | null = null;
    if (inline) {
      // Serverless: work after the response is not guaranteed, so wait for the session
      // (within the host's synchronous limit) and verify it before answering.
      const remaining = ctx.env.attestationInlineBudgetMs - (Date.now() - startedAt);
      await withDeadline(runBackend(ctx, att, challenge, Math.max(5_000, remaining - 4_000)), Math.max(3_000, remaining - 1_500), () => {
        att.status = "failed";
        att.failureReason = `The attestation did not finish within ${Math.round(ctx.env.attestationInlineBudgetMs / 1000)} s, the limit for one serverless request.`;
        log({ ...ctx, now: new Date() }, "attestation.backend", false, att.id, att.failureReason);
      });
      if (att.status === "received") {
        try {
          checks = (await verifyAttestation({ ...ctx, now: new Date(ctx.now.getTime() + (Date.now() - startedAt)) }, att.id)).checks;
        } catch (e) {
          att.failureReason = (e as Error).message.slice(0, 300);
        }
      }
    } else if (useBackend) {
      backgroundTask = runBackend(ctx, att, challenge);
    }
    return { attestation: att, challenge, signedRequest: req.signedRequest, appId: req.appId, instructions: req.instructions, backgroundTask, checks };
  } catch (e) {
    log(ctx, "attestation.request", false, null, (e as Error).message);
    throw e;
  }
}

/** Resolves when `work` settles, or calls `onTimeout` and resolves once the deadline passes. */
async function withDeadline(work: Promise<void>, ms: number, onTimeout: () => void): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), ms);
  });
  const winner = await Promise.race([work.then(() => "done" as const), late]);
  clearTimeout(timer);
  if (winner === "late") onTimeout();
}

/** Runs the real zkTLS session; records the outcome on the attestation. Never throws. */
function runBackend(ctx: Ctx, att: Attestation, challenge: Challenge, timeoutMs?: number): Promise<void> {
  return ctx.provider
    .runBackendAttestation({ challenge, username: att.subject.username, timeoutMs, onDiagnostics: (d) => { att.diagnostics = d; } })
    .then((payload) => {
      if (att.status !== "pending") return; // already timed out or replaced
      ctx.store.payloads.set(att.id, payload);
      att.status = "received";
      att.attestedAt = new Date(Number(payload.timestamp)).toISOString();
      log({ ...ctx, now: new Date() }, "attestation.backend", true, att.id, "zkTLS session completed, awaiting verification");
    })
    .catch((e: unknown) => {
      if (att.status !== "pending") return;
      att.status = "failed";
      att.failureReason = e instanceof Error ? e.message.slice(0, 300) : "The Primus attestation failed.";
      log({ ...ctx, now: new Date() }, "attestation.backend", false, att.id, att.failureReason);
    });
}

/** Live only: attaches the attestation returned by the browser zkTLS session. */
export function submitAttestation(ctx: Ctx, id: string, payload: PrimusAttestation): Attestation {
  const att = ctx.store.attestations.get(id);
  if (!att || att.mode !== ctx.mode) fail("not_found", "Attestation not found.", 404);
  try {
    if (ctx.mode !== "live") fail("not_allowed", "Demo attestations are generated by the server and cannot be replaced.", 409);
    if (att.method !== "extension") fail("not_allowed", "Only extension-path attestations accept a browser or pasted attestation. This one is produced by the Primus backend.", 409);
    if (att.status !== "pending") fail("invalid_state", `Attestation is ${att.status}, expected pending.`, 409);
    checkChallenge(att.challengeId, ctx.mode, att.subject.username, ctx.now, ctx.store);
    ctx.store.payloads.set(att.id, payload);
    att.status = "received";
    att.attestedAt = new Date(Number(payload.timestamp)).toISOString();
    log(ctx, "attestation.submit", true, att.id, "payload received");
    return att;
  } catch (e) {
    log(ctx, "attestation.submit", false, att.id, (e as Error).message);
    throw e;
  }
}

export async function verifyAttestation(ctx: Ctx, id: string): Promise<{ attestation: Attestation; checks: VerificationCheck[] }> {
  const att = ctx.store.attestations.get(id);
  if (!att || att.mode !== ctx.mode) fail("not_found", "Attestation not found.", 404);
  try {
    requireCapability(ctx.mode, "attestationVerification", ctx.env);
    if (att.status === "verified") return { attestation: att, checks: [] };
    if (att.status === "rejected" || att.status === "failed") fail("invalid_state", "Attestation was rejected. Request a new one.", 409);
    const payload = ctx.store.payloads.get(att.id);
    if (att.status !== "received" || !payload) fail("invalid_state", "No attestation payload has been received yet.", 409);

    // Single-use challenge, expiry and subject are enforced before any crypto.
    checkChallenge(att.challengeId, ctx.mode, att.subject.username, ctx.now, ctx.store);

    const result = await checkAttestation(payload, {
      mode: ctx.mode,
      attestorAddress: ctx.env.attestorAddress,
      now: ctx.now,
      maxAgeMs: LIMITS.attestationMaxAgeMs,
      clockSkewMs: LIMITS.clockSkewMs,
      expected: {
        username: att.subject.username,
        githubId: att.subject.githubId,
        createdAt: att.profile?.createdAt ?? null,
        nonce: att.nonce,
        challengeId: att.challengeId,
        usedSignatureHashes: ctx.store.usedSignatures,
      },
    });
    att.dataHash = result.dataHash;
    att.signatureHash = result.signatureHash;
    att.attestorAddress = result.signer;

    if (!result.ok) {
      att.status = "rejected";
      att.failureReason = result.checks.filter((c) => !c.passed).map((c) => c.label).join(", ");
      log(ctx, "attestation.verify", false, att.id, `rejected: ${att.failureReason}`);
      return { attestation: att, checks: result.checks };
    }

    // Success: consume the challenge and burn the signature atomically (single process).
    consumeChallenge(att.challengeId, ctx.now, ctx.store);
    if (att.signatureHash) ctx.store.usedSignatures.add(att.signatureHash);
    att.status = "verified";
    att.verifiedAt = ctx.now.toISOString();
    att.attestedFields = result.fields;
    att.attestedAt = new Date(Number(payload.timestamp)).toISOString();
    att.expiresAt = new Date(Math.min(Number(payload.timestamp) + LIMITS.evidenceTtlMs, ctx.now.getTime() + LIMITS.evidenceTtlMs)).toISOString();
    log(ctx, "attestation.verify", true, att.id, ctx.mode === "demo" ? "verified (SIMULATED)" : "verified");
    return { attestation: att, checks: result.checks };
  } catch (e) {
    log(ctx, "attestation.verify", false, att.id, (e as Error).message);
    throw e;
  }
}

export function listAttestations(ctx: Ctx, subject?: string): Attestation[] {
  return [...ctx.store.attestations.values()]
    .filter((a) => a.mode === ctx.mode && (!subject || a.subject.username.toLowerCase() === subject.toLowerCase()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100);
}

export function getAttestation(ctx: Ctx, id: string): Attestation {
  const a = ctx.store.attestations.get(id);
  if (!a || a.mode !== ctx.mode) fail("not_found", "Attestation not found.", 404);
  return a;
}
