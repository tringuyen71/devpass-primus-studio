"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useEffectiveUsername, useSettings } from "@/components/SettingsProvider";
import type { Attestation, Passport, Proof, VerificationCheck } from "@/lib/types";
import { ApiError, api } from "./api";
import { cacheRecord, useEvaluation, useFlowRecords } from "./hooks";

export type StepId = "attest" | "submit" | "verifyAtt" | "proof" | "verifyProof" | "passport";

/** Drives the Verification Center. All verdicts come from the server. */
export function useVerificationFlow() {
  const { mode, revealInputs, active } = useSettings();
  const username = useEffectiveUsername();
  const ev = useEvaluation();
  const rec = useFlowRecords();
  const [busy, setBusy] = useState<StepId | null>(null);
  const [errors, setErrors] = useState<Partial<Record<StepId, ApiError>>>({});
  const [checks, setChecks] = useState<VerificationCheck[] | null>(null);
  const [request, setRequest] = useState<{ signedRequest: string | null; appId: string | null; instructions: string } | null>(null);

  const reloadRef = useRef(rec.reload);
  useEffect(() => {
    reloadRef.current = rec.reload;
  });

  // Poll while the DVC proof or the backend zkTLS session is running.
  const proofPending = rec.proof?.status === "pending" || (rec.attestation?.method === "backend" && rec.attestation.status === "pending");
  useEffect(() => {
    if (!proofPending) return;
    const t = setInterval(() => reloadRef.current(), 2500);
    return () => clearInterval(t);
  }, [proofPending]);

  const run = useCallback(async (step: StepId, fn: () => Promise<void>) => {
    setBusy(step);
    setErrors((e) => ({ ...e, [step]: undefined }));
    try {
      await fn();
    } catch (e) {
      setErrors((x) => ({ ...x, [step]: e instanceof ApiError ? e : new ApiError(0, "unknown", (e as Error).message) }));
    } finally {
      setBusy(null);
    }
  }, []);

  const { ids, setIds } = rec;

  return {
    mode,
    username,
    active,
    ev,
    rec,
    busy,
    errors,
    checks,
    request,
    requestAttestation: (method: "backend" | "extension" = "backend") =>
      run("attest", async () => {
        const res = await api<{ attestation: Attestation; signedRequest: string | null; appId: string | null; instructions: string; checks: VerificationCheck[] | null }>("/api/attestations", {
          method: "POST",
          body: { mode, username, method },
        });
        cacheRecord(res.attestation);
        setIds({ attestationId: res.attestation.id, proofId: undefined, passportId: undefined });
        setRequest({ signedRequest: res.signedRequest, appId: res.appId, instructions: res.instructions });
        setChecks(res.checks);
        rec.reload();
      }),
    /**
     * Real Primus zkTLS session in this browser (needs the Primus extension).
     * The SDK is loaded on demand. The secret never reaches the browser: it only
     * receives the public app id and a request already signed by the server.
     */
    startBrowserAttestation: () =>
      run("submit", async () => {
        if (!request?.signedRequest || !request.appId) throw new ApiError(0, "no_request", "Request an attestation first.");
        const { PrimusZKTLS } = await import("@primuslabs/zktls-js-sdk");
        const sdk = new PrimusZKTLS();
        let attestation: unknown;
        try {
          await sdk.init(request.appId);
          attestation = await sdk.startAttestation(request.signedRequest);
        } catch (e) {
          const err = e as { code?: string; message?: string };
          throw new ApiError(0, `primus_${err.code ?? "error"}`, err.message || "The Primus attestation did not complete.");
        }
        await api("/api/attestations", { method: "POST", body: { mode, attestationId: ids.attestationId, attestation } });
        rec.reload();
      }),
    submitAttestation: (raw: string) =>
      run("submit", async () => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          throw new ApiError(0, "invalid_json", "That is not valid JSON. Paste the attestation object returned by the Primus SDK.");
        }
        await api("/api/attestations", { method: "POST", body: { mode, attestationId: ids.attestationId, attestation: parsed } });
        rec.reload();
      }),
    verifyAttestation: () =>
      run("verifyAtt", async () => {
        const res = await api<{ attestation: Attestation; checks: VerificationCheck[] }>(`/api/attestations/${ids.attestationId}/verify`, { method: "POST" });
        cacheRecord(res.attestation);
        setChecks(res.checks);
        rec.reload();
      }),
    generateProof: () =>
      run("proof", async () => {
        const res = await api<{ proof: Proof }>("/api/proofs", { method: "POST", body: { mode, attestationId: ids.attestationId } });
        setIds({ proofId: res.proof.id, passportId: undefined });
        rec.reload();
      }),
    verifyProof: () =>
      run("verifyProof", async () => {
        await api(`/api/proofs/${ids.proofId}/verify`, { method: "POST" });
        rec.reload();
      }),
    issuePassport: () =>
      run("passport", async () => {
        const res = await api<{ passport: Passport }>("/api/passports", { method: "POST", body: { mode, proofId: ids.proofId, revealInputs } });
        setIds({ passportId: res.passport.id });
        rec.reload();
      }),
    reset: () => {
      setIds(null);
      setChecks(null);
      setRequest(null);
      setErrors({});
    },
  };
}
