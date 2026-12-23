import type { NetworkProbe } from "./types";

/** True when every WebSocket attempt failed: this host cannot run server-side zkTLS sessions. Client-safe (no `ws`). */
export function websocketBlocked(p: NetworkProbe | null | undefined): boolean {
  if (!p) return false;
  const ws = p.results.filter((r) => r.scheme === "wss" && !r.skipped);
  return ws.length > 0 && ws.every((r) => !r.ok);
}
