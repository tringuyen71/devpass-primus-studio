import { NextResponse } from "next/server";
import { handle, modeFromQuery } from "@/lib/api";
import { getCapabilities, readEnv } from "@/lib/config";

export const dynamic = "force-dynamic";

/**
 * Capability flags derived from server config. Exposes env var NAMES, booleans
 * and a masked public app id only. Never a secret, a token or a full endpoint URL.
 * Optional ?mode=demo|live selects which flags are returned as `active`.
 */
export const GET = handle({ bucket: "caps", perMinute: 120 }, async (req) => {
  const env = readEnv();
  return NextResponse.json(getCapabilities(env, modeFromQuery(req, env.defaultMode)));
});
