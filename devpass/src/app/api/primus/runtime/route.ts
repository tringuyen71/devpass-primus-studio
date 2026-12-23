import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { readEnv } from "@/lib/config";
import { probeCoreRuntime } from "@/lib/primus/core-sdk";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Runtime check for the backend attestation path. Loads @primuslabs/zktls-core-sdk
 * (WASM or native), fetches Primus algorithm nodes and reports the outcome.
 * Keeps the SDK session warm for the next attestation on this instance. Runs no
 * attestation and returns phase timings only (no secrets).
 * With ?connect=1 it also tries WebSocket and HTTPS connections from this host to the
 * Primus network, which tells whether the host can run server-side attestations at all.
 */
export const GET = handle({ bucket: "primus-runtime", perMinute: 12 }, async (req) => {
  const env = readEnv();
  // Passing the secret (server side only) lets the warm session be reused by the next attestation.
  const connect = new URL(req.url).searchParams.get("connect") === "1";
  const probe = await probeCoreRuntime(env.primusAppId ?? "", undefined, 45_000, env.primusAppSecret ?? undefined, connect);
  return NextResponse.json({ probe }, { status: probe.ok ? 200 : 503 });
});
