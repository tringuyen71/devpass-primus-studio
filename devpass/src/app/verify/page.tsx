"use client";

import clsx from "clsx";
import { CheckCircle2, Clock, HelpCircle, Loader2, ScanSearch, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Card, CopyHash, ErrorState, Field, LoadingBlock, ModeBadge, PageHeader, fmtDate } from "@/components/ui";
import { api, ApiError } from "@/lib/client/api";
import type { VerificationResult, VerifyOutcome } from "@/lib/types";

const OUTCOME: Record<VerifyOutcome, { title: string; tone: string; icon: ReactNode }> = {
  valid: { title: "Verified", tone: "border-mint/40 bg-mint/10 text-mint", icon: <ShieldCheck className="h-6 w-6" /> },
  valid_simulated: { title: "Simulated: not verified", tone: "border-amber-400/40 bg-amber-400/10 text-amber-200", icon: <ShieldAlert className="h-6 w-6" /> },
  invalid: { title: "Invalid", tone: "border-rose-400/40 bg-rose-400/10 text-rose-300", icon: <XCircle className="h-6 w-6" /> },
  expired: { title: "Expired", tone: "border-rose-400/40 bg-rose-400/10 text-rose-300", icon: <Clock className="h-6 w-6" /> },
  stale: { title: "Stale: re-verify", tone: "border-amber-400/40 bg-amber-400/10 text-amber-200", icon: <Clock className="h-6 w-6" /> },
  not_found: { title: "Not found", tone: "border-white/20 bg-white/5 text-slate-200", icon: <HelpCircle className="h-6 w-6" /> },
  unverifiable: { title: "Unrecognised ID", tone: "border-white/20 bg-white/5 text-slate-200", icon: <HelpCircle className="h-6 w-6" /> },
};

function formatAge(seconds: number): string {
  if (seconds < 90) return `${seconds}s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  if (seconds < 172800) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86400)} days`;
}

function ResultView({ r }: { r: VerificationResult }) {
  const o = OUTCOME[r.outcome];
  return (
    <div className="space-y-5" aria-live="polite">
      <div className={clsx("flex items-start gap-4 rounded-2xl border p-5", o.tone)}>
        {o.icon}
        <div>
          <p className="font-display text-2xl font-semibold">{o.title}</p>
          <p className="mt-1 text-sm opacity-90">{r.summary}</p>
        </div>
        {r.mode && <span className="ml-auto"><ModeBadge mode={r.mode} simulated={r.simulated} /></span>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <h3 className="label-caps mb-3">Record</h3>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-slate-400">Type</dt><dd className="capitalize text-white">{r.kind}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-400">ID</dt><dd><CopyHash value={r.id} label="ID" /></dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-400">Checked</dt><dd className="text-slate-200">{fmtDate(r.checkedAt)}</dd></div>
          </dl>
        </Card>
        <Card>
          <h3 className="label-caps mb-3">Subject binding</h3>
          {r.subject ? (
            <p className="text-sm text-slate-300">
              Bound to GitHub account <code className="mono rounded bg-black/30 px-1.5 py-0.5 text-white">@{r.subject.username}</code>
              {r.subject.githubId !== null && <> (id <span className="mono">{r.subject.githubId}</span>)</>}. The attestation, proof and passport must all name this account.
            </p>
          ) : (
            <p className="text-sm text-slate-400">No subject: the record could not be resolved.</p>
          )}
        </Card>
        <Card className="sm:col-span-2">
          <h3 className="label-caps mb-3">Freshness</h3>
          {r.freshness ? (
            <dl className="grid gap-3 text-sm sm:grid-cols-4">
              <div><dt className="text-slate-400">Issued</dt><dd className="text-slate-200">{fmtDate(r.freshness.issuedAt)}</dd></div>
              <div><dt className="text-slate-400">Expires</dt><dd className={r.freshness.expired ? "text-rose-300" : "text-slate-200"}>{fmtDate(r.freshness.expiresAt)}</dd></div>
              <div><dt className="text-slate-400">Age</dt><dd className="mono text-slate-200">{formatAge(r.freshness.ageSeconds)}</dd></div>
              <div><dt className="text-slate-400">Attestation</dt><dd className={r.freshness.stale ? "text-amber-200" : "text-mint"}>{r.freshness.stale ? "older than 7 days (stale)" : "recent"}</dd></div>
            </dl>
          ) : (
            <p className="text-sm text-slate-400">No freshness information because no record was found.</p>
          )}
        </Card>
      </div>

      <Card>
        <h3 className="label-caps mb-3">Checks</h3>
        <ul className="divide-y divide-white/10">
          {r.checks.map((c) => (
            <li key={c.id} className="flex items-start gap-3 py-2.5 text-sm">
              {c.passed ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-mint" aria-label="passed" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" aria-label="failed" />}
              <div><p className="font-medium text-white">{c.label}</p><p className="text-xs text-slate-400">{c.detail}</p></div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function VerifyInner() {
  const params = useSearchParams();
  const initial = params.get("id") ?? "";
  const [id, setId] = useState(initial);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(false);
  const ranFor = useRef<string | null>(null);

  const run = useCallback(async (value: string) => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await api<{ result: VerificationResult }>("/api/verify", { method: "POST", body: { id: value.trim() } });
      setResult(res.result);
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initial && ranFor.current !== initial) {
      ranFor.current = initial;
      setId(initial);
      void run(initial);
    }
  }, [initial, run]);

  return (
    <>
      <PageHeader title="Public Verification" subtitle="Paste a passport ID, proof ID or attestation ID. DevPass re-checks the record from scratch and never assumes it is valid." />
      <Card className="mb-6">
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (id.trim()) void run(id);
          }}
        >
          <div className="flex-1">
            <Field label="Passport, proof or attestation ID" htmlFor="verify-id" hint="Example formats: demo_pp_… (Demo passport), sim_proof_…, pp_… (Live passport).">
              <input id="verify-id" className="input mono" autoComplete="off" spellCheck={false} value={id} onChange={(e) => setId(e.target.value)} placeholder="demo_pp_3f9a…" maxLength={128} />
            </Field>
          </div>
          <button type="submit" className="btn-primary" disabled={!id.trim() || loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ScanSearch className="h-4 w-4" aria-hidden />} Verify
          </button>
        </form>
      </Card>
      {loading && <LoadingBlock label="Verifying" />}
      {error && <ErrorState message={error.message} onRetry={() => void run(id)} />}
      {result && <ResultView r={result} />}
      {!loading && !error && !result && <p className="text-sm text-slate-400">No result yet. Enter an ID above.</p>}
    </>
  );
}

export default function VerifyPage() {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <VerifyInner />
    </Suspense>
  );
}
