import { NextResponse } from "next/server";
import { handle, modeFromQuery } from "@/lib/api";
import { sanitizeUsername } from "@/lib/security";
import { getProfileEvaluation } from "@/lib/services/attestations";
import { makeCtx } from "@/lib/services/common";

export const dynamic = "force-dynamic";

/** Server-side GitHub fetch (token optional). Demo mode returns seeded SAMPLE data. */
export const GET = handle<{ username: string }>({ bucket: "github", perMinute: 20 }, async (req, params) => {
  const username = sanitizeUsername(params.username);
  const mode = modeFromQuery(req);
  const ctx = makeCtx(mode);
  const result = await getProfileEvaluation(ctx, username);
  return NextResponse.json({ mode, simulated: mode === "demo", ...result });
});
