"use client";

import { Activity, ArrowRight, Info } from "lucide-react";
import Link from "next/link";
import { BreakdownBars, ScoreGauge } from "@/components/ScoreGauge";
import { useSettings } from "@/components/SettingsProvider";
import { Card, CredentialStatusBadge, EmptyState, ErrorState, LoadingBlock, ModeBadge, PageHeader, fmtDate } from "@/components/ui";
import { useAudit, useCredentials, useEvaluation, useFlowRecords } from "@/lib/client/hooks";
import type { CredentialStatus } from "@/lib/types";

const ORDER: CredentialStatus[] = ["verified", "attested", "eligible", "expired", "locked"];

export default function DashboardPage() {
  const { mode, hydrated } = useSettings();
  const ev = useEvaluation();
  const rec = useFlowRecords();
  const creds = useCredentials(ev.data, rec, mode);
  const audit = useAudit(mode);

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={ev.username ? `Reputation overview for @${ev.username}.` : "Your reputation overview."}
        actions={<ModeBadge mode={mode} />}
      />

      {!hydrated || ev.loading ? (
        <LoadingBlock label="Loading reputation" />
      ) : !ev.username ? (
        <EmptyState
          title="Add your GitHub username"
          body="Live mode never guesses an account. Enter a username in Settings to load real public GitHub data."
          action={<Link href="/settings" className="btn-primary">Open Settings</Link>}
        />
      ) : ev.error ? (
        <ErrorState message={ev.error.message} missingEnv={ev.error.missingEnv} onRetry={ev.reload} />
      ) : ev.data ? (
        <div className="grid gap-6 lg:grid-cols-5">
          <Card strong className="lg:col-span-2">
            <p className="label-caps mb-4">Developer Reputation Score</p>
            <ScoreGauge score={ev.data.score.total} tierLabel={ev.data.score.tier.label} />
            <p className="mt-4 text-center text-xs text-slate-400">
              {ev.data.simulated
                ? "DEMO: computed from seeded sample data. Not a verified score."
                : rec.passport && !rec.passport.simulated
                  ? "Backed by a verified Live passport."
                  : "Computed from public GitHub data. Not yet attested or proven."}
            </p>
            <Link href="/verification" className="btn-primary mt-5 w-full">
              {rec.passport ? "Re-verify" : "Verify this score"} <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </Card>

          <Card className="lg:col-span-3">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Score breakdown</h2>
              <Link href="/docs#scoring" className="text-xs text-sky hover:underline">Formula</Link>
            </div>
            <BreakdownBars breakdown={ev.data.score} />
            {ev.data.score.insufficientData.length > 0 && (
              <details className="mt-5 rounded-xl border border-amber-400/25 bg-amber-400/5 p-3 text-sm text-amber-100">
                <summary className="flex cursor-pointer items-center gap-2 font-medium">
                  <Info className="h-4 w-4" aria-hidden /> Insufficient data on {ev.data.score.insufficientData.length} input(s), counted as 0
                </summary>
                <ul className="mt-2 space-y-1 text-xs text-amber-100/80">
                  {ev.data.score.insufficientData.map((m) => <li key={m}>{m}</li>)}
                </ul>
              </details>
            )}
            {ev.data.profile.notes.length > 0 && (
              <ul className="mt-4 space-y-1 text-xs text-slate-400">
                {ev.data.profile.notes.map((n) => <li key={n}>{n}</li>)}
              </ul>
            )}
          </Card>

          <Card className="lg:col-span-3">
            <h2 className="mb-4 text-lg font-semibold text-white">Credential status</h2>
            {creds ? (
              <>
                <ul className="mb-4 flex flex-wrap gap-2" aria-label="Status summary">
                  {ORDER.map((s) => (
                    <li key={s} className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-1.5 text-sm">
                      <span className="mono mr-2 text-white">{creds.filter((c) => c.status === s).length}</span>
                      <span className="capitalize text-slate-400">{s}</span>
                    </li>
                  ))}
                </ul>
                <ul className="divide-y divide-white/10">
                  {creds.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <p className="text-sm font-medium text-white">{c.name}</p>
                        <p className="text-xs text-slate-400">{c.levelLabel ?? "Threshold not reached"}</p>
                      </div>
                      <CredentialStatusBadge status={c.status} simulated={c.simulated} />
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </Card>

          <Card className="lg:col-span-2">
            <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-white"><Activity className="h-4 w-4 text-mint" aria-hidden /> Recent activity</h2>
            {audit.loading ? (
              <LoadingBlock />
            ) : audit.data && audit.data.entries.length > 0 ? (
              <ul className="space-y-3">
                {audit.data.entries.slice(0, 8).map((a) => (
                  <li key={a.id} className="text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="mono text-slate-200">{a.action}</span>
                      <span className={a.ok ? "text-mint" : "text-rose-300"}>{a.ok ? "ok" : "rejected"}</span>
                    </div>
                    <p className="truncate text-xs text-slate-500">{fmtDate(a.at)} · {a.detail}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-400">No verification activity yet in {mode} mode. Start in the Verification Center.</p>
            )}
          </Card>
        </div>
      ) : null}
    </>
  );
}
