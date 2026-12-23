import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, IdSchema, modeFromQuery, ModeSchema, readJson } from "@/lib/api";
import { sanitizeId, sanitizeUsername } from "@/lib/security";
import { makeCtx, publicPassport } from "@/lib/services/common";
import { issuePassport, listPassports } from "@/lib/services/passports";

export const dynamic = "force-dynamic";

const Body = z.object({
  mode: ModeSchema,
  proofId: IdSchema,
  holder: z.string().max(80).optional(),
  revealInputs: z.boolean().optional(),
});

export const POST = handle({ bucket: "pp-write", perMinute: 10, mutation: true }, async (req) => {
  const body = await readJson(req, Body);
  const passport = issuePassport(makeCtx(body.mode), {
    proofId: sanitizeId(body.proofId),
    holder: body.holder,
    revealInputs: body.revealInputs,
  });
  return NextResponse.json({ passport: publicPassport(passport) }, { status: 201 });
});

export const GET = handle({ bucket: "pp-read", perMinute: 60 }, async (req) => {
  const mode = modeFromQuery(req);
  const subject = req.nextUrl.searchParams.get("subject");
  const list = listPassports(makeCtx(mode), subject ? sanitizeUsername(subject) : undefined);
  return NextResponse.json({ mode, passports: list.map(publicPassport) });
});
