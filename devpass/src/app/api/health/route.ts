import { NextResponse } from "next/server";
import { handle } from "@/lib/api";

export const dynamic = "force-dynamic";

export const GET = handle({ bucket: "health", perMinute: 120 }, async () =>
  NextResponse.json({
    status: "ok",
    service: "devpass",
    time: new Date().toISOString(),
    store: "in-memory (not for production; see src/lib/store.ts)",
  }),
);
