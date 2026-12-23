import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { readEnv } from "@/lib/config";
import { probeCoreRuntime } from "@/lib/primus/core-sdk";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Runtime check for the backend attestation path. Loads @primuslabs/zktls-core-sdk
 * (WASM or native), fetches Primus algorithm nodes and reports the outcome.
 * Needs no secret and runs no attestation.
 */
export const GET = handle({ bucket: "primus-runtime", perMinute: 4 }, async () => {
  const env = readEnv();
  const probe = await probeCoreRuntime(env.primusAppId ?? "");
  return NextResponse.json({ probe }, { status: probe.ok ? 200 : 503 });
});
