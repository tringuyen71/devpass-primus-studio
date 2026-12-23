import { NextResponse } from "next/server";
import { handle, modeFromQuery } from "@/lib/api";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Recent audit entries for a mode. Contains no IPs, secrets or payloads. */
export const GET = handle({ bucket: "audit", perMinute: 60 }, async (req) => {
  const mode = modeFromQuery(req);
  const entries = getStore()
    .audit.filter((a) => a.mode === mode)
    .slice(-50)
    .reverse();
  return NextResponse.json({ mode, entries });
});
