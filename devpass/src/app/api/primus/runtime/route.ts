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
 */
export const GET = handle({ bucket: "primus-runtime", perMinute: 12 }, async () => {
  const env = readEnv();
  // Passing the secret (server side only) lets the warm session be reused by the next attestation.
  const probe = await probeCoreRuntime(env.primusAppId ?? "", undefined, 45_000, env.primusAppSecret ?? undefined);
  return NextResponse.json({ probe }, { status: probe.ok ? 200 : 503 });
});
