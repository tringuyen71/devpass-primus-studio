import type { AttestationDiagnostics } from "@/lib/types";
import { NetworkProbeView } from "./NetworkProbeView";

/** Timing, what was attested, and the sanitised SDK error. Nothing here is secret. */
export function DiagnosticsView({ d }: { d: AttestationDiagnostics }) {
  const e = d.sdkError;
  return (
    <details className="rounded-lg border border-white/10 bg-white/[0.02] p-3 text-xs text-slate-400" open={Boolean(e)}>
      <summary className="cursor-pointer text-slate-300">Diagnostics (no secrets)</summary>
      <div className="mono mt-2 space-y-1 break-words">
        <p>
          timing: {d.phases.map((p) => `${p.name} ${p.ms} ms`).join(" · ") || "none"} · total {d.totalMs} ms · {d.coldStart ? "cold start" : "warm"}
          {d.failedPhase ? ` · failed at ${d.failedPhase}` : ""}
        </p>
        {d.request && (
          <p>
            request: {d.request.method} {d.request.host}
            {d.request.path} · headers [{d.request.headerNames.join(", ")}] · {d.request.algorithm}/{d.request.resultType} · parse {d.request.parsePaths.join(" ")}
          </p>
        )}
        {d.attempts && d.attempts.length > 0 && <p>attempts: {d.attempts.map((a) => `#${a.attempt} ${a.algorithm} code ${a.code}${a.retcode ? ` retcode ${a.retcode}` : ""} (${a.ms} ms)`).join(" · ")}</p>}
        {d.configuredMode && <p>mode: PRIMUS_ATTESTATION_MODE={d.configuredMode}{d.configuredMode === "auto" ? " (proxytls first, mpctls on the next attempt after a connection failure)" : ""}</p>}
        {e && (
          <>
            <p className="text-amber-200">
              sdk error: {e.name} code {e.code}
              {e.subCode ? `:${e.subCode}` : ""}
              {e.messageIsGeneric ? " (SDK shows its generic text for this code)" : ""}
              {e.retcode ? ` · retcode ${e.retcode}` : ""}
            </p>
            {e.retdesc && <p>retdesc: {e.retdesc}</p>}
            {e.errlog && (
              <p>
                errlog: {e.errlog.code ?? "-"} {e.errlog.type ?? ""} {e.errlog.desc ?? ""}
              </p>
            )}
            {e.stages.length > 0 && <p>stages: {e.stages.map((s) => `${s.stage}=${s.statusDescription ?? s.status ?? "?"}${s.errCode ? `(${s.errCode})` : ""}`).join(" · ")}</p>}
          </>
        )}
        {d.network && <NetworkProbeView p={d.network} />}
        <p>
          node {d.node} · instance up {d.instanceUptimeSec}s
        </p>
      </div>
    </details>
  );
}
