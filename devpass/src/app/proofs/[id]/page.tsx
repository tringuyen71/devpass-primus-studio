"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Card, CopyHash, ErrorState, LoadingBlock, ModeBadge, PageHeader, fmtDate } from "@/components/ui";
import { useApi } from "@/lib/client/hooks";
import type { Attestation, Proof } from "@/lib/types";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
      <dt className="text-slate-400">{label}</dt>
      <dd className="min-w-0 text-right text-slate-100">{children}</dd>
    </div>
  );
}

export default function ProofDetailPage() {
  const { id } = useParams<{ id: string }>();
  const proof = useApi<{ proof: Proof }>(id ? `/api/proofs/${encodeURIComponent(id)}` : null);
  const p = proof.data?.proof ?? null;
  const att = useApi<{ attestation: Omit<Attestation, "profile"> }>(p ? `/api/attestations/${p.attestationId}` : null);
  const a = att.data?.attestation ?? null;

  return (
    <>
      <Link href="/proofs" className="mb-4 inline-flex items-center gap-1.5 text-sm text-sky hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden /> Proof Explorer</Link>
      <PageHeader title="Proof detail" subtitle={id} actions={p ? <ModeBadge mode={p.mode} simulated={p.simulated} /> : undefined} />
      {proof.loading ? (
        <LoadingBlock />
      ) : proof.error ? (
        <ErrorState message={proof.error.status === 404 ? "No proof with this ID exists on this server. It may have been lost on restart (in-memory store)." : proof.error.message} onRetry={proof.reload} />
      ) : p ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <h2 className="mb-2 text-lg font-semibold text-white">Proof</h2>
            <dl className="divide-y divide-white/10">
              <Row label="Status"><span className="capitalize">{p.status}</span></Row>
              <Row label="Mode">{p.mode}{p.simulated ? " (simulated)" : ""}</Row>
              <Row label="Proof hash"><CopyHash value={p.proofHash} label="proof hash" /></Row>
              <Row label="DVC task"><CopyHash value={p.dvcJob.taskId} label="task ID" /></Row>
              <Row label="Program"><CopyHash value={p.dvcJob.programId} label="program ID" /></Row>
              <Row label="Task status">{p.dvcJob.status}</Row>
              <Row label="Created">{fmtDate(p.createdAt)}</Row>
              <Row label="Verified">{fmtDate(p.verifiedAt)}</Row>
              <Row label="Expires">{fmtDate(p.expiresAt)}</Row>
            </dl>
            {p.failureReason && <p className="mt-3 text-sm text-rose-300">{p.failureReason}</p>}
          </Card>
          <Card>
            <h2 className="mb-2 text-lg font-semibold text-white">Public outputs</h2>
            {p.publicOutputs ? (
              <dl className="divide-y divide-white/10">
                <Row label="Subject">@{p.publicOutputs.subject}</Row>
                <Row label="Score"><span className="mono">{p.publicOutputs.score}</span></Row>
                <Row label="Tier" >{p.publicOutputs.tier}</Row>
                <Row label="Attestation hash"><CopyHash value={p.publicOutputs.attestationHash} label="attestation hash" /></Row>
                <Row label="Nonce"><CopyHash value={p.publicOutputs.nonce} label="nonce" /></Row>
              </dl>
            ) : (
              <p className="text-sm text-slate-400">No public outputs yet. They are recorded only after the proof is verified (Live) or generated (Demo).</p>
            )}
            <Link href={`/verify?id=${encodeURIComponent(p.id)}`} className="btn-ghost mt-4">Run public verification</Link>
          </Card>
          <Card className="lg:col-span-2">
            <h2 className="mb-2 text-lg font-semibold text-white">Source attestation</h2>
            {att.loading ? <LoadingBlock /> : a ? (
              <dl className="divide-y divide-white/10">
                <Row label="Attestation ID"><CopyHash value={a.id} label="attestation ID" head={14} /></Row>
                <Row label="Status"><span className="capitalize">{a.status}</span></Row>
                <Row label="Subject">@{a.subject.username}{a.subject.githubId !== null && <span className="mono text-slate-400"> · id {a.subject.githubId}</span>}</Row>
                <Row label="Data hash"><CopyHash value={a.dataHash} label="data hash" /></Row>
                <Row label="Signer"><CopyHash value={a.attestorAddress} label="signer" /></Row>
                <Row label="Attested at">{fmtDate(a.attestedAt)}</Row>
              </dl>
            ) : <p className="text-sm text-slate-400">Attestation record not available.</p>}
          </Card>
        </div>
      ) : null}
    </>
  );
}
