"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useSettings } from "@/components/SettingsProvider";
import { Card, CredentialStatusBadge, EmptyState, ErrorState, LoadingBlock, ModeBadge, PageHeader } from "@/components/ui";
import { CREDENTIALS } from "@/lib/credentials";
import { useCredentials, useEvaluation, useFlowRecords } from "@/lib/client/hooks";
import type { CredentialStatus } from "@/lib/types";

const FILTERS: ("all" | CredentialStatus)[] = ["all", "locked", "eligible", "attested", "verified", "expired"];

export default function CredentialsPage() {
  const { mode } = useSettings();
  const ev = useEvaluation();
  const rec = useFlowRecords();
  const creds = useCredentials(ev.data, rec, mode);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<(typeof FILTERS)[number]>("all");

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return CREDENTIALS.map((def) => ({ def, state: creds?.find((c) => c.id === def.id) ?? null, elig: ev.data?.eligibility.find((e) => e.id === def.id) ?? null })).filter(({ def, state }) => {
      if (term && !`${def.name} ${def.description} ${def.rule} ${def.evidenceSource}`.toLowerCase().includes(term)) return false;
      if (status !== "all") return (state?.status ?? "locked") === status;
      return true;
    });
  }, [q, status, creds, ev.data]);

  return (
    <>
      <PageHeader title="Credential Explorer" subtitle="Every credential, its rule and threshold, where the evidence comes from, and your current status." actions={<ModeBadge mode={mode} />} />
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <label htmlFor="cred-search" className="sr-only">Search credentials</label>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
          <input id="cred-search" className="input !pl-10" placeholder="Search by name, rule or evidence source" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={status === f} onClick={() => setStatus(f)}
              className={`min-h-11 rounded-full border px-3.5 text-sm capitalize transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky ${status === f ? "border-mint/50 bg-mint/10 text-mint" : "border-white/15 text-slate-300 hover:bg-white/5"}`}>
              {f}
            </button>
          ))}
        </div>
      </div>

      {ev.loading && <LoadingBlock label="Evaluating eligibility" />}
      {ev.error && <div className="mb-6"><ErrorState message={ev.error.message} onRetry={ev.reload} /></div>}
      {!ev.username && !ev.loading && <p className="mb-6 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-slate-300">Add a GitHub username in Settings to see your status. Showing the catalog only.</p>}

      {rows.length === 0 ? (
        <EmptyState title="No credentials match" body="Try a different search term or status filter." />
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {rows.map(({ def, state, elig }) => (
            <li key={def.id}>
              <Card className="h-full">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-xl font-semibold text-white">{def.name}</h2>
                  <CredentialStatusBadge status={state?.status ?? "locked"} simulated={state?.simulated} />
                </div>
                <p className="mt-1 text-sm text-slate-400">{def.description}</p>
                <dl className="mt-4 space-y-3 text-sm">
                  <div><dt className="label-caps">Rule</dt><dd className="mono text-slate-200">{def.rule}</dd></div>
                  <div><dt className="label-caps">Evidence source</dt><dd className="text-slate-300">{def.evidenceSource}</dd></div>
                  <div>
                    <dt className="label-caps">Thresholds</dt>
                    <dd>
                      <ul className="mt-1 grid gap-1.5 sm:grid-cols-3">
                        {def.levels.map((l) => {
                          const reached = (elig?.achievedLevel ?? 0) >= l.level;
                          return (
                            <li key={l.level} className={`rounded-lg border px-2.5 py-1.5 text-xs ${reached ? "border-mint/40 bg-mint/10 text-mint" : "border-white/10 text-slate-400"}`}>
                              L{l.level}: {l.label}
                            </li>
                          );
                        })}
                      </ul>
                    </dd>
                  </div>
                  <div>
                    <dt className="label-caps">Your measured value</dt>
                    <dd className="mono text-slate-200">
                      {elig ? (elig.value === null ? "Insufficient data" : `${Math.round(elig.value * 100) / 100} ${def.unit}`) : "Not loaded"}
                      {elig?.nextThreshold != null && elig.value !== null && <span className="text-slate-500"> · next at {elig.nextThreshold}</span>}
                    </dd>
                    {elig?.note && <p className="mt-1 text-xs text-amber-200">{elig.note}</p>}
                  </div>
                </dl>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
