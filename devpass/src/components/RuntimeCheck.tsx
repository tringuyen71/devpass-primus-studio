"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { ApiError, api } from "@/lib/client/api";

interface Probe {
  ok: boolean;
  durationMs: number;
  nodesReachable: boolean;
  warm: boolean;
  diagnostics: { coldStart: boolean; phases: { name: string; ms: number }[] } | null;
  error: string | null;
}

/** Checks that the server can load the Primus core SDK and reach Primus. No secret, no attestation. */
export function RuntimeCheck() {
  const [state, setState] = useState<{ busy: boolean; probe: Probe | null; error: string | null }>({ busy: false, probe: null, error: null });
  return (
    <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-white">Backend runtime check</p>
          <p className="text-xs text-slate-400">Loads @primuslabs/zktls-core-sdk on the server and reaches the Primus algorithm nodes. Runs no attestation and needs no secret.</p>
        </div>
        <button
          type="button"
          className="btn-ghost"
          disabled={state.busy}
          onClick={async () => {
            setState({ busy: true, probe: null, error: null });
            try {
              const res = await api<{ probe: Probe }>("/api/primus/runtime");
              setState({ busy: false, probe: res.probe, error: null });
            } catch (e) {
              setState({ busy: false, probe: null, error: e instanceof ApiError ? e.message : "Check failed." });
            }
          }}
        >
          {state.busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Run check
        </button>
      </div>
      <div role="status" aria-live="polite" className="mt-3 text-sm">
        {state.probe && (
          <p className={state.probe.ok ? "text-mint" : "text-rose-300"}>
            {state.probe.ok ? `Runtime OK in ${state.probe.durationMs} ms (${state.probe.warm ? "already warm" : "cold start"}). Primus nodes ${state.probe.nodesReachable ? "reachable" : "not reachable"}.` : `Runtime failed: ${state.probe.error}`}
            {state.probe.diagnostics && <span className="mono block text-xs text-slate-400">{state.probe.diagnostics.phases.map((p) => `${p.name} ${p.ms} ms`).join(" · ") || "no phases"}</span>}
          </p>
        )}
        {state.error && <p className="text-rose-300">{state.error}</p>}
      </div>
    </div>
  );
}
