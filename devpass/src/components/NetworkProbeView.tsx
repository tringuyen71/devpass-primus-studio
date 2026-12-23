import type { NetworkProbe } from "@/lib/types";
import { websocketBlocked } from "@/lib/net-status";

/** Result of opening wss/https connections from this server to the Primus network. */
export function NetworkProbeView({ p }: { p: NetworkProbe }) {
  const blocked = websocketBlocked(p);
  const httpsOk = p.results.some((r) => r.scheme === "https" && r.ok);
  return (
    <div className="space-y-1">
      <p className="text-slate-300">network check from this host ({new Date(p.checkedAt).toISOString().slice(11, 19)} UTC):</p>
      <ul className="space-y-0.5">
        {p.results.map((r, i) => (
          <li key={`${r.name}-${i}`} className={r.skipped ? "text-slate-500" : r.ok ? "text-mint" : "text-rose-300"}>
            {r.scheme} {r.host} ({r.name}): {r.skipped ? `skipped, ${r.skipped}` : r.ok ? `ok${r.status ? ` HTTP ${r.status}` : ""} in ${r.ms} ms` : `FAILED in ${r.ms} ms${r.status ? ` HTTP ${r.status}` : ""}: ${r.error ?? "unknown"}`}
          </li>
        ))}
      </ul>
      {blocked && (
        <p className="rounded-md border border-amber-400/30 bg-amber-400/[0.06] p-2 text-amber-100">
          {httpsOk ? "Plain HTTPS to Primus works, but no WebSocket could be opened. " : "No connection to Primus could be opened. "}
          Server-side attestation cannot work from this host. Run DevPass on a long-running host that allows outbound WebSockets (see Docs, "Where the backend path can run"), or use the browser extension path.
        </p>
      )}
    </div>
  );
}
