/**
 * Route handler toolkit: consistent error envelope, zod validation, rate
 * limiting and CSRF guard. Every route handler goes through `handle`.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z, ZodError } from "zod";
import { CapabilityUnavailableError } from "./config";
import { GitHubError } from "./providers/github";
import { SecurityError, clientKey, guardMutation, rateLimit } from "./security";
import { getStore } from "./store";
import type { ApiErrorBody, AppMode } from "./types";

export const ModeSchema = z.enum(["demo", "live"]);
export const UsernameSchema = z.string().min(1).max(40);
export const IdSchema = z.string().min(8).max(96);

export function errorResponse(status: number, code: string, message: string, headers?: HeadersInit) {
  const body: ApiErrorBody = { error: { code, message } };
  return NextResponse.json(body, { status, headers });
}

export function toErrorResponse(e: unknown): NextResponse {
  if (e instanceof CapabilityUnavailableError) {
    return NextResponse.json(
      { error: { code: "capability_unavailable", message: e.message, capability: e.capability, missingEnv: e.missingEnv } },
      { status: 503 },
    );
  }
  if (e instanceof SecurityError) return errorResponse(e.status, e.code, e.message);
  if (e instanceof ZodError) {
    const first = e.issues[0];
    return errorResponse(400, "validation_error", `${first?.path.join(".") || "body"}: ${first?.message ?? "invalid input"}`);
  }
  if (e instanceof GitHubError) {
    const status = e.code === "not_found" ? 404 : e.code === "rate_limited" ? 429 : 502;
    return errorResponse(status, `github_${e.code}`, e.message);
  }
  // Never leak internals or stack traces to clients.
  console.error("[devpass] unhandled error:", e instanceof Error ? e.message : "unknown");
  return errorResponse(500, "internal_error", "Unexpected server error.");
}

interface HandleOpts {
  /** Rate limit bucket name and per-minute budget. */
  bucket: string;
  perMinute: number;
  mutation?: boolean;
}

export function handle<P = Record<string, string>>(
  opts: HandleOpts,
  fn: (req: NextRequest, params: P) => Promise<NextResponse | Response>,
) {
  return async (req: NextRequest, ctx: { params: Promise<P> }): Promise<NextResponse | Response> => {
    try {
      const rl = rateLimit(`${opts.bucket}:${clientKey(req.headers)}`, opts.perMinute, 60_000, Date.now(), getStore());
      if (!rl.ok) {
        return errorResponse(429, "rate_limited", "Too many requests. Slow down.", { "Retry-After": String(rl.retryAfterSec) });
      }
      if (opts.mutation) guardMutation(req.headers);
      return await fn(req, await ctx.params);
    } catch (e) {
      return toErrorResponse(e);
    }
  };
}

export async function readJson<T extends z.ZodTypeAny>(req: NextRequest, schema: T): Promise<z.infer<T>> {
  const text = await req.text();
  if (text.length > 64 * 1024) throw new SecurityError("payload_too_large", "Request body too large.", 413);
  let raw: unknown;
  try {
    raw = text ? JSON.parse(text) : {};
  } catch {
    throw new SecurityError("invalid_json", "Body must be valid JSON.", 400);
  }
  return schema.parse(raw);
}

export function modeFromQuery(req: NextRequest, fallback: AppMode = "demo"): AppMode {
  const m = req.nextUrl.searchParams.get("mode");
  if (m === null) return fallback;
  return ModeSchema.parse(m);
}

export { PrimusAttestationSchema } from "./primus/schema";
