/**
 * Reachability probe for the Primus network, run from the server that will do the attestation.
 *
 * The zkTLS session needs an outbound WebSocket (wss) from this host to the Primus algorithm node; a host
 * that blocks or resets it fails with Primus error 10003/10004 ("connect to pado error"). Plain HTTPS to the
 * same host usually works, so both are tried to show the difference. Only the Primus hosts listed in
 * `ALLOWED_HOST` are contacted, with a short timeout, and nothing sensitive is sent.
 */
import WebSocket from "ws";
import type { NetworkProbe } from "../types";

export const ALLOWED_HOST = /(^|\.)(padolabs\.org|primuslabs\.xyz)$/i;

export interface ProbeTarget {
  name: string;
  url: string | undefined;
}

function tidy(message: string): string {
  return message.replace(/\s+/g, " ").slice(0, 160);
}

function probeWs(name: string, url: string, host: string, timeoutMs: number): Promise<NetworkProbe["results"][number]> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let done = false;
    const finish = (r: Partial<NetworkProbe["results"][number]>) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        ws.terminate();
      } catch {
        /* already closed */
      }
      resolve({ name, host, scheme: "wss", ok: false, ms: Date.now() - t0, ...r });
    };
    const ws = new WebSocket(url, { handshakeTimeout: timeoutMs });
    const timer = setTimeout(() => finish({ error: `no WebSocket handshake within ${timeoutMs} ms` }), timeoutMs + 500);
    ws.on("open", () => finish({ ok: true }));
    ws.on("unexpected-response", (_req, res) => finish({ status: res.statusCode, error: `server answered HTTP ${res.statusCode} instead of upgrading` }));
    ws.on("error", (e: NodeJS.ErrnoException) => finish({ error: tidy(`${e.code ? `${e.code}: ` : ""}${e.message}`) }));
  });
}

async function probeHttps(name: string, host: string, timeoutMs: number): Promise<NetworkProbe["results"][number]> {
  const t0 = Date.now();
  try {
    const res = await fetch(`https://${host}/`, { method: "HEAD", signal: AbortSignal.timeout(timeoutMs) });
    return { name, host, scheme: "https", ok: true, ms: Date.now() - t0, status: res.status };
  } catch (e) {
    const cause = (e as { cause?: { code?: string } }).cause?.code;
    return { name, host, scheme: "https", ok: false, ms: Date.now() - t0, error: tidy(`${cause ? `${cause}: ` : ""}${(e as Error).message}`) };
  }
}

export async function probePrimusNetwork(targets: ProbeTarget[], timeoutMs = 4_000, allowHost: RegExp = ALLOWED_HOST): Promise<NetworkProbe> {
  const jobs: Promise<NetworkProbe["results"][number]>[] = [];
  const seenHosts = new Set<string>();
  for (const t of targets) {
    if (!t.url) continue;
    let u: URL;
    try {
      u = new URL(t.url);
    } catch {
      jobs.push(Promise.resolve({ name: t.name, host: "invalid", scheme: "wss", ok: false, ms: 0, skipped: "not a valid URL" }));
      continue;
    }
    if (u.protocol !== "wss:" || !allowHost.test(u.hostname)) {
      jobs.push(Promise.resolve({ name: t.name, host: u.hostname, scheme: "wss", ok: false, ms: 0, skipped: "host is not a known Primus host" }));
      continue;
    }
    jobs.push(probeWs(t.name, t.url, u.host, timeoutMs));
    if (!seenHosts.has(u.host)) {
      seenHosts.add(u.host);
      jobs.push(probeHttps("https (same host)", u.host, timeoutMs));
    }
  }
  return { checkedAt: new Date().toISOString(), results: await Promise.all(jobs) };
}
