import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { isDemoId } from "@/lib/crypto";
import { sanitizeId } from "@/lib/security";
import { makeCtx, publicPassport } from "@/lib/services/common";
import { getPassport } from "@/lib/services/passports";

export const dynamic = "force-dynamic";

export const GET = handle<{ id: string }>({ bucket: "pp-read", perMinute: 60 }, async (_req, params) => {
  const id = sanitizeId(params.id);
  return NextResponse.json({ passport: publicPassport(getPassport(makeCtx(isDemoId(id) ? "demo" : "live"), id)) });
});
