"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useEffectiveUsername, useSettings } from "@/components/SettingsProvider";
import { deriveCredentials } from "@/lib/credentials";
import type {
  AppMode,
  Attestation,
  AuditEntry,
  Credential,
  CredentialEligibility,
  CredentialId,
  GitHubProfile,
  Passport,
  Proof,
  ScoreBreakdown,
} from "@/lib/types";
import { ApiError, api } from "./api";

export interface Async<T> {
  data: T | null;
  loading: boolean;
  error: ApiError | null;
  reload: () => void;
}

export function useApi<T>(path: string | null): Async<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(path !== null);
  const [error, setError] = useState<ApiError | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (path === null) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api<T>(path)
      .then((d) => !cancelled && setData(d))
      .catch((e: ApiError) => !cancelled && (setError(e), setData(null)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [path, tick]);

  return { data, loading, error, reload: useCallback(() => setTick((t) => t + 1), []) };
}

export interface Evaluation {
  mode: AppMode;
  simulated: boolean;
  profile: GitHubProfile;
  score: ScoreBreakdown;
  eligibility: CredentialEligibility[];
}

export function useEvaluation(): Async<Evaluation> & { username: string } {
  const { mode, hydrated } = useSettings();
  const username = useEffectiveUsername();
  const path = hydrated && username ? `/api/github/${encodeURIComponent(username)}?mode=${mode}` : null;
  return { ...useApi<Evaluation>(path), username };
}

/* ------------------------------------------------------------------ Flow */

/**
 * Display-only cache of the last server-confirmed record. Serverless hosts may
 * answer the next request from a fresh instance that has never seen the record;
 * this keeps the page coherent. It is never sent back and never trusted by the
 * server: public verification always re-checks server state.
 */
const recKey = (id: string) => `devpass.rec.v1:${id}`;
export function cacheRecord(rec: { id: string }): void {
  try {
    sessionStorage.setItem(recKey(rec.id), JSON.stringify(rec));
  } catch {
    /* storage unavailable: nothing to cache */
  }
}
function readCached<T extends { id: string }>(id: string | undefined): T | null {
  if (!id) return null;
  try {
    const raw = sessionStorage.getItem(recKey(id));
    const v = raw ? (JSON.parse(raw) as T) : null;
    return v && v.id === id ? v : null;
  } catch {
    return null;
  }
}

export interface FlowIds {
  attestationId?: string;
  proofId?: string;
  passportId?: string;
}

const flowKey = (mode: AppMode, user: string) => `devpass.flow.v1:${mode}:${user.toLowerCase()}`;

/** Remembers non-secret record ids for the current mode + username. */
export function useFlowIds() {
  const { mode, hydrated } = useSettings();
  const username = useEffectiveUsername();
  const [ids, setIdsState] = useState<FlowIds>({});

  useEffect(() => {
    if (!hydrated || !username) return setIdsState({});
    try {
      setIdsState(JSON.parse(localStorage.getItem(flowKey(mode, username)) ?? "{}") as FlowIds);
    } catch {
      setIdsState({});
    }
  }, [mode, username, hydrated]);

  const setIds = useCallback(
    (patch: FlowIds | null) => {
      setIdsState((prev) => {
        const next = patch === null ? {} : { ...prev, ...patch };
        if (username) localStorage.setItem(flowKey(mode, username), JSON.stringify(next));
        return next;
      });
    },
    [mode, username],
  );

  return { ids, setIds };
}

export interface FlowRecords {
  attestation: Attestation | null;
  proof: Proof | null;
  passport: Passport | null;
  loading: boolean;
  reload: () => void;
}

export function useFlowRecords(): FlowRecords & { ids: FlowIds; setIds: (p: FlowIds | null) => void } {
  const { ids, setIds } = useFlowIds();
  const att = useApi<{ attestation: Attestation }>(ids.attestationId ? `/api/attestations/${ids.attestationId}` : null);
  const proof = useApi<{ proof: Proof }>(ids.proofId ? `/api/proofs/${ids.proofId}` : null);
  const pp = useApi<{ passport: Passport }>(ids.passportId ? `/api/passports/${ids.passportId}` : null);

  // Records are lost when the in-memory server restarts: forget stale ids.
  const cachedAtt = att.error?.status === 404 ? readCached<Attestation>(ids.attestationId) : null;
  useEffect(() => {
    const gone = (e: ApiError | null) => e?.status === 404;
    if ((gone(att.error) && !cachedAtt) || gone(proof.error) || gone(pp.error)) {
      setIds({
        attestationId: gone(att.error) && !cachedAtt ? undefined : ids.attestationId,
        proofId: gone(proof.error) ? undefined : ids.proofId,
        passportId: gone(pp.error) ? undefined : ids.passportId,
      });
    }
  }, [att.error, proof.error, pp.error, ids, setIds, cachedAtt]);

  return {
    ids,
    setIds,
    attestation: att.data?.attestation ?? cachedAtt,
    proof: proof.data?.proof ?? null,
    passport: pp.data?.passport ?? null,
    loading: att.loading || proof.loading || pp.loading,
    reload: () => {
      att.reload();
      proof.reload();
      pp.reload();
    },
  };
}

/** Credential statuses for the current user, from the passport if issued, otherwise from evidence. */
export function useCredentials(ev: Evaluation | null, rec: Pick<FlowRecords, "attestation" | "proof" | "passport">, mode: AppMode): Credential[] | null {
  const [now] = useState(() => new Date());
  return useMemo(() => {
    if (rec.passport) return rec.passport.credentials;
    if (!ev) return null;
    const a = rec.attestation;
    const p = rec.proof;
    const proven: Partial<Record<CredentialId, number>> = {};
    for (const c of p?.publicOutputs?.credentials ?? []) proven[c.id] = c.level;
    return deriveCredentials(
      ev.eligibility,
      {
        mode,
        attestation: a ? { verified: a.status === "verified", simulated: a.simulated, expiresAt: a.expiresAt } : null,
        proof: p ? { verified: p.status === "verified", simulated: p.simulated, expiresAt: p.expiresAt, provenLevels: proven } : null,
      },
      now,
    );
  }, [ev, rec.attestation, rec.proof, rec.passport, mode, now]);
}

export function useAudit(mode: AppMode) {
  return useApi<{ entries: AuditEntry[] }>(`/api/audit?mode=${mode}`);
}
