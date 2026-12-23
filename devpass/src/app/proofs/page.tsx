"use client";

import Link from "next/link";
import { useState } from "react";
import { useSettings, useEffectiveUsername } from "@/components/SettingsProvider";
import { Card, CopyHash, EmptyState, ErrorState, LoadingBlock, ModeBadge, PageHeader, fmtDate } from "@/components/ui";
import { useApi } from "@/lib/client/hooks";
import type { Attestation, Proof } from "@/lib/types";

type Tab = "proofs" | "attestations";

export default function ProofExplorerPage() {
  const { mode, hydrated } = useSettings();
  const username = useEffectiveUsername();
  const [tab, setTab] = useState<Tab>("proofs");
  const subject = username ? `&subject=${encodeURIComponent(username)}` : "";
  const proofs = useApi<{ proofs: Proof[] }>(hydrated && username ? `/api/proofs?mode=${mode}${subject}` : null);
  const atts = useApi<{ attestations: Omit<Attestation, "profile">[] }>(hydrated && username ? `/api/attestations?mode=${mode}${subject}` : null);
  const active = tab === "proofs" ? proofs : atts;

  return (
    <>
      <PageHeader title="Proof Explorer" subtitle={`Proofs and attestations for @${username || "…"} in ${mode} mode. Records live in server memory and reset on restart.`} actions={<ModeBadge mode={mode} />} />
      <div role="tablist" aria-label="Record type" className="mb-5 flex gap-2">
        {(["proofs", "attestations"] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} type="button" onClick={() => setTab(t)}
            className={`min-h-11 rounded-full border px-4 text-sm capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky ${tab === t ? "border-mint/50 bg-mint/10 text-mint" : "border-white/15 text-slate-300 hover:bg-white/5"}`}>
            {t} {active === (t === "proofs" ? proofs : atts) && active.data ? `(${tab === "proofs" ? proofs.data?.proofs.length ?? 0 : atts.data?.attestations.length ?? 0})` : ""}
          </button>
        ))}
      </div>

      {!username ? (
        <EmptyState title="No account selected" body="Add a GitHub username in Settings to list its records." action={<Link href="/settings" className="btn-primary">Open Settings</Link>} />
      ) : active.loading ? (
        <LoadingBlock />
      ) : active.error ? (
        <ErrorState message={active.error.message} onRetry={active.reload} />
      ) : tab === "proofs" ? (
        proofs.data && proofs.data.proofs.length > 0 ? (
          <ul className="space-y-3">
            {proofs.data.proofs.map((p) => (
              <li key={p.id}>
                <Link href={`/proofs/${p.id}`} className="glass block p-4 transition hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="mono text-white">{p.id}</span>
                    <span className="flex items-center gap-2"><span className="text-sm capitalize text-slate-300">{p.status}</span><ModeBadge mode={p.mode} simulated={p.simulated} /></span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">Created {fmtDate(p.createdAt)} · proof hash <span className="mono">{p.proofHash ? `${p.proofHash.slice(0, 12)}…` : "pending"}</span></p>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No proofs yet" body="Proofs appear after you generate one in the Verification Center." action={<Link href="/verification" className="btn-primary">Open Verification Center</Link>} />
        )
      ) : atts.data && atts.data.attestations.length > 0 ? (
        <ul className="space-y-3">
          {atts.data.attestations.map((a) => (
            <li key={a.id}>
              <Card className="!p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CopyHash value={a.id} label="attestation ID" head={14} />
                  <span className="flex items-center gap-2"><span className="text-sm capitalize text-slate-300">{a.status}</span><ModeBadge mode={a.mode} simulated={a.simulated} /></span>
                </div>
                <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
                  <div><dt className="label-caps">Created</dt><dd className="text-slate-300">{fmtDate(a.createdAt)}</dd></div>
                  <div><dt className="label-caps">Data hash</dt><dd><CopyHash value={a.dataHash} label="data hash" /></dd></div>
                  <div><dt className="label-caps">Signer</dt><dd><CopyHash value={a.attestorAddress} label="signer" /></dd></div>
                </dl>
                {a.failureReason && <p className="mt-2 text-xs text-rose-300">Rejected: {a.failureReason}</p>}
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No attestations yet" body="Request one in the Verification Center." action={<Link href="/verification" className="btn-primary">Open Verification Center</Link>} />
      )}
    </>
  );
}
