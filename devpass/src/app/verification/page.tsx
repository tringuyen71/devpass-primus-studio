"use client";

import { ArrowRight, Loader2, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { CapabilityPanel } from "@/components/CapabilityPanel";
import { ConfigStatusPanel } from "@/components/ConfigStatusPanel";
import { useSettings } from "@/components/SettingsProvider";
import { StepCard } from "@/components/StepCard";
import { CopyHash, ErrorState, Field, ModeBadge, PageHeader, fmtDate } from "@/components/ui";
import { useVerificationFlow, type StepId } from "@/lib/client/flow";
import type { CapabilityKey, StepState } from "@/lib/types";

function Run({ id, busy, onClick, disabled, children }: { id: StepId; busy: StepId | null; onClick: () => void; disabled?: boolean; children: string }) {
  const working = busy === id;
  return (
    <button type="button" className="btn-primary" onClick={onClick} disabled={disabled || busy !== null}>
      {working && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {working ? "Working…" : children}
    </button>
  );
}

export default function VerificationPage() {
  const f = useVerificationFlow();
  const { setUsername, mode, caps: allCaps } = useSettings();
  const extPath = allCaps?.config.primus.paths.extension;
  const inline = allCaps?.config.runtime.attestationExecution === "inline";
  const budget = allCaps?.config.runtime.inlineBudgetSeconds ?? 50;
  const [draft, setDraft] = useState("");
  const [pasted, setPasted] = useState("");
  const [extension, setExtension] = useState<boolean | null>(null);
  const [warm, setWarm] = useState<{ state: "idle" | "warming" | "ready" | "failed"; ms?: number; cold?: boolean; error?: string }>({ state: "idle" });
  const { attestation: att, proof, passport } = f.rec;
  const caps = f.active;
  const live = mode === "live";

  const unavailable = (k: CapabilityKey) => (caps && !caps[k].available ? `${caps[k].reason}${caps[k].missingEnv.length ? ` Missing: ${caps[k].missingEnv.join(", ")}.` : ""}` : undefined);

  // ---- derive each step state from server records only
  const s1: StepState = !f.username ? "idle" : f.ev.loading ? "pending" : f.ev.error ? "failed" : f.ev.data ? "success" : "idle";
  const s2: StepState = unavailable("zktlsAttestation") ? "unavailable" : f.busy === "attest" ? "pending" : f.errors.attest ? "failed" : att ? (att.status === "failed" ? "failed" : att.status === "pending" && live ? "pending" : "success") : "idle";
  const s3: StepState = unavailable("attestationVerification") ? "unavailable" : f.busy === "verifyAtt" ? "pending" : att?.status === "verified" ? "success" : att?.status === "rejected" || f.errors.verifyAtt ? "failed" : "idle";
  const dvcUnavail = unavailable("dvc") ?? unavailable("zkvmProof");
  const s4: StepState = dvcUnavail ? "unavailable" : f.busy === "proof" ? "pending" : proof?.status === "pending" ? "pending" : proof?.status === "failed" ? "failed" : f.errors.proof ? "failed" : proof ? "success" : "idle";
  const s5: StepState = unavailable("proofVerification") ? "unavailable" : f.busy === "verifyProof" ? "pending" : proof?.status === "verified" ? "success" : proof?.status === "rejected" || f.errors.verifyProof ? "failed" : "idle";
  const s6: StepState = unavailable("passportIssuance") ? "unavailable" : f.busy === "passport" ? "pending" : passport ? "success" : f.errors.passport ? "failed" : "idle";

  const attReady = att?.status === "received" || att?.status === "verified";
  const backendReady = live && !!allCaps?.config.primus.paths.backend.ready;
  // Start the WASM runtime and Primus node discovery before the user asks for an attestation,
  // so the request itself does not pay the cold start. Best effort: another server instance may answer later.
  useEffect(() => {
    if (!backendReady) return;
    let cancelled = false;
    setWarm({ state: "warming" });
    api<{ probe: { ok: boolean; durationMs: number; error: string | null; diagnostics: { coldStart: boolean } | null } }>("/api/primus/runtime")
      .then((r) => !cancelled && setWarm(r.probe.ok ? { state: "ready", ms: r.probe.durationMs, cold: r.probe.diagnostics?.coldStart } : { state: "failed", error: r.probe.error ?? "Runtime check failed." }))
      .catch((e: Error) => !cancelled && setWarm({ state: "failed", error: e.message }));
    return () => {
      cancelled = true;
    };
  }, [backendReady]);
  const awaitingZkTls = live && att?.method === "extension" && att.status === "pending";
  const backendRunning = live && att?.method === "backend" && att.status === "pending";
  useEffect(() => {
    if (awaitingZkTls) setExtension(!!(window as unknown as { primus?: unknown }).primus);
  }, [awaitingZkTls]);

  const err = (id: StepId) => f.errors[id] && <ErrorState message={f.errors[id]!.message} missingEnv={f.errors[id]!.missingEnv} />;

  return (
    <>
      <PageHeader
        title="Verification Center"
        subtitle="Each step shows what the server actually did. Nothing is marked successful unless the server recorded it."
        actions={
          <div className="flex items-center gap-2">
            <ModeBadge mode={mode} />
            <button type="button" className="btn-ghost" onClick={f.reset}>
              <RotateCcw className="h-4 w-4" aria-hidden /> Start over
            </button>
          </div>
        }
      />

      <details className="glass mb-6 p-4" open={live && !f.active?.passportIssuance.available}>
        <summary className="cursor-pointer text-sm font-medium text-white">Capability status ({mode})</summary>
        <div className="mt-4 space-y-5"><CapabilityPanel compact />{live && <ConfigStatusPanel />}</div>
      </details>

      <ol className="space-y-4">
        <StepCard n={1} title="Connect GitHub" state={s1} simulated={mode === "demo"} description="Enter the GitHub username to attest. Only public data is read.">
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim()) setUsername(draft);
            }}
          >
            <div className="flex-1">
              <Field label="GitHub username" htmlFor="gh-user" hint={mode === "demo" ? "Demo: any name yields a deterministic seeded sample profile, not real data." : undefined}>
                <input id="gh-user" className="input" autoComplete="off" spellCheck={false} placeholder={mode === "demo" ? "octo-demo" : "your-github-login"} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={40} />
              </Field>
            </div>
            <button type="submit" className="btn-ghost" disabled={!draft.trim()}>Use this account</button>
          </form>
          {f.username && <p className="text-sm text-slate-300">Active account: <code className="mono rounded bg-black/30 px-1.5 py-0.5">@{f.username}</code></p>}
          {f.ev.error && <ErrorState message={f.ev.error.message} missingEnv={f.ev.error.missingEnv} onRetry={f.ev.reload} />}
          {f.ev.data && (
            <p className="text-sm text-slate-300">
              Score <span className="mono text-white">{f.ev.data.score.total}</span> ({f.ev.data.score.tier.label}) from {f.ev.data.simulated ? "seeded sample" : "public GitHub"} data.
              {f.ev.data.score.insufficientData.length > 0 && <span className="text-amber-200"> {f.ev.data.score.insufficientData.length} inputs are insufficient data.</span>}
            </p>
          )}
        </StepCard>

        <StepCard n={2} title="Request Primus zkTLS attestation" state={s2} simulated={mode === "demo"} unavailableReason={unavailable("zktlsAttestation")}
          description={live ? `The server issues a one-time challenge and runs the zkTLS session for api.github.com itself with the Primus core SDK. No extension or template needed.${inline ? ` On this host the request waits up to ${budget} s and verifies the result before answering.` : ""}` : "Demo: the server generates a simulated attestation locally. No zkTLS session takes place."}>
          {backendReady && warm.state !== "idle" && (
            <p className="text-xs text-slate-400" role="status" aria-live="polite">
              Primus runtime: {warm.state === "warming" ? "warming up on the server" : warm.state === "ready" ? `ready (${Math.round((warm.ms ?? 0) / 100) / 10} s${warm.cold ? ", cold start" : ", already warm"})` : `not ready: ${warm.error}`}
            </p>
          )}
          {err("attest")}
          <Run id="attest" busy={f.busy} onClick={() => f.requestAttestation("backend")} disabled={s2 === "unavailable" || !f.username || s1 !== "success"}>{att ? "Request a new attestation" : "Request attestation"}</Run>
          {backendRunning && <p className="flex items-center gap-2 text-sm text-sky" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Primus is attesting api.github.com over zkTLS (usually 10 to 60 seconds). This page updates automatically.</p>}
          {att?.status === "failed" && <ErrorState message={`The Primus attestation failed: ${att.failureReason ?? "unknown error"}. Request a new one.`} />}
          {att?.diagnostics && (
            <p className="mono break-words text-xs text-slate-500">
              timing: {att.diagnostics.phases.map((p) => `${p.name} ${p.ms} ms`).join(" · ")} · total {att.diagnostics.totalMs} ms · {att.diagnostics.coldStart ? "cold start" : "warm"}{att.diagnostics.failedPhase ? ` · failed at ${att.diagnostics.failedPhase}` : ""}
            </p>
          )}
          {att && (
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="label-caps">Attestation ID</dt><dd><CopyHash value={att.id} label="attestation ID" /></dd></div>
              <div><dt className="label-caps">Challenge expires</dt><dd className="text-slate-200">{fmtDate(att.expiresAt)}</dd></div>
              <div><dt className="label-caps">Nonce</dt><dd><CopyHash value={att.nonce} label="nonce" /></dd></div>
              <div><dt className="label-caps">Status</dt><dd className="capitalize text-slate-200">{att.status}{att.simulated ? " (simulated)" : ""}</dd></div>
            </dl>
          )}
          {live && !awaitingZkTls && (
            <details className="rounded-lg border border-white/10 p-3">
              <summary className="cursor-pointer text-sm text-slate-300">Optional: browser extension path (fallback)</summary>
              <div className="mt-3 space-y-3 text-sm text-slate-400">
                <p>Uses the Primus Chrome extension and a GitHub template from the Primus console. Primus templates cannot capture GitHub fields today, so use the backend path above unless you have a working template.</p>
                {extPath && !extPath.ready && <p className="text-amber-200">Unavailable. Missing: {extPath.missingEnv.map((m) => <code key={m} className="mono mr-1 rounded bg-black/30 px-1.5 py-0.5">{m}</code>)}</p>}
                <Run id="attest" busy={f.busy} onClick={() => f.requestAttestation("extension")} disabled={!extPath?.ready || !f.username || s1 !== "success"}>Request via browser extension</Run>
              </div>
            </details>
          )}
          {awaitingZkTls && (
            <div className="space-y-4 rounded-xl border border-sky/25 bg-sky/5 p-4">
              <p className="text-sm text-sky-100">{f.request?.instructions ?? "Awaiting the zkTLS result from your browser."}</p>
              <p className="text-xs text-slate-300">
                Primus extension:{" "}
                {extension === null ? "checking" : extension ? <span className="text-mint">detected</span> : <span className="text-amber-200">not detected. Install it from the Chrome Web Store (&quot;Primus&quot;), enable it, then reload this page.</span>}
              </p>
              {err("submit")}
              <Run id="submit" busy={f.busy} onClick={f.startBrowserAttestation} disabled={!f.request?.signedRequest || !f.request.appId}>Start Primus attestation</Run>
              {!f.request?.signedRequest && <p className="text-xs text-amber-200">This page was reloaded, so the signed request is gone. Request a new attestation to continue.</p>}
              <details className="rounded-lg border border-white/10 p-3">
                <summary className="cursor-pointer text-sm text-slate-300">Advanced: paste attestation JSON (fallback and debugging)</summary>
                <div className="mt-3 space-y-3">
                  <Field label="Attestation JSON from the Primus SDK" htmlFor="att-json" hint="The server verifies it exactly like a browser result. Reference: github.com/primus-labs/zktls-js-sdk.">
                    <textarea id="att-json" className="input mono min-h-28 resize-y" spellCheck={false} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder='{"recipient":"0x…","request":{…},"data":"…","signatures":["0x…"]}' />
                  </Field>
                  <Run id="submit" busy={f.busy} onClick={() => f.submitAttestation(pasted)} disabled={!pasted.trim()}>Submit pasted attestation</Run>
                </div>
              </details>
            </div>
          )}
        </StepCard>

        <StepCard n={3} title="Verify attestation" state={s3} simulated={mode === "demo"} unavailableReason={unavailable("attestationVerification")}
          description="The server checks the signature, nonce, freshness, source and subject binding. It never trusts a client-supplied result.">
          {err("verifyAtt")}
          <Run id="verifyAtt" busy={f.busy} onClick={f.verifyAttestation} disabled={s3 === "unavailable" || !attReady || att?.status === "verified"}>Verify attestation</Run>
          {att?.status === "rejected" && <ErrorState message={`Rejected: ${att.failureReason ?? "one or more checks failed"}. Request a new attestation.`} />}
          {f.checks && f.checks.length > 0 && (
            <ul className="space-y-1.5 text-sm" aria-label="Attestation checks">
              {f.checks.map((c) => (
                <li key={c.id} className="flex items-start gap-2">
                  <span className={c.passed ? "text-mint" : "text-rose-300"} aria-label={c.passed ? "passed" : "failed"}>{c.passed ? "✓" : "✕"}</span>
                  <span><span className="text-white">{c.label}.</span> <span className="text-slate-400">{c.detail}</span></span>
                </li>
              ))}
            </ul>
          )}
          {att?.status === "verified" && <p className="text-sm text-slate-300">Verified {fmtDate(att.verifiedAt)}. Data hash <CopyHash value={att.dataHash} label="data hash" />{att.simulated && <span className="ml-2 text-amber-200">SIMULATED</span>}</p>}
        </StepCard>

        <StepCard n={4} title="Generate proof (Primus DVC + zkVM)" state={s4} simulated={mode === "demo"} unavailableReason={dvcUnavail}
          description="The verified attestation is submitted to a DVC task. A zkVM guest computes the score and credential predicates privately.">
          {err("proof")}
          <Run id="proof" busy={f.busy} onClick={f.generateProof} disabled={s4 === "unavailable" || att?.status !== "verified" || !!proof}>Generate proof</Run>
          {proof && (
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="label-caps">Proof ID</dt><dd><CopyHash value={proof.id} label="proof ID" /></dd></div>
              <div><dt className="label-caps">DVC task</dt><dd><CopyHash value={proof.dvcJob.taskId} label="task ID" /> <span className="text-slate-400">{proof.dvcJob.status}</span></dd></div>
              <div><dt className="label-caps">Proof hash</dt><dd><CopyHash value={proof.proofHash} label="proof hash" /></dd></div>
              <div><dt className="label-caps">Status</dt><dd className="capitalize text-slate-200">{proof.status}{proof.simulated ? " (simulated)" : ""}</dd></div>
            </dl>
          )}
          {proof?.status === "pending" && <p className="flex items-center gap-2 text-sm text-sky"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Waiting for the DVC prover. Checking every 3 seconds.</p>}
          {proof?.status === "failed" && <ErrorState message={proof.failureReason ?? "Proof generation failed."} />}
        </StepCard>

        <StepCard n={5} title="Verify proof" state={s5} simulated={mode === "demo"} unavailableReason={unavailable("proofVerification")}
          description="The proof is verified and its public outputs are compared with a server-side recomputation of the score.">
          {err("verifyProof")}
          <Run id="verifyProof" busy={f.busy} onClick={f.verifyProof} disabled={s5 === "unavailable" || proof?.status !== "received"}>Verify proof</Run>
          {proof?.status === "rejected" && <ErrorState message={`Rejected: ${proof.failureReason ?? "verification failed"}.`} />}
          {proof?.status === "verified" && <p className="text-sm text-slate-300">Verified {fmtDate(proof.verifiedAt)}. Proven score <span className="mono text-white">{proof.publicOutputs?.score}</span>, tier {proof.publicOutputs?.tier}.{proof.simulated && <span className="ml-2 text-amber-200">SIMULATED, not zero-knowledge</span>}</p>}
        </StepCard>

        <StepCard n={6} title="Issue passport" state={s6} simulated={mode === "demo"} unavailableReason={unavailable("passportIssuance")}
          description="A passport is issued only from a verified attestation and proof bound to the same GitHub account.">
          {err("passport")}
          <Run id="passport" busy={f.busy} onClick={f.issuePassport} disabled={s6 === "unavailable" || proof?.status !== "verified" || !!passport}>Issue passport</Run>
          {passport && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-slate-300">Passport <CopyHash value={passport.id} label="passport ID" /></span>
              <Link href="/passport" className="btn-primary">View passport <ArrowRight className="h-4 w-4" aria-hidden /></Link>
            </div>
          )}
        </StepCard>
      </ol>
    </>
  );
}
