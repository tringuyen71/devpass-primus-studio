/** Small server-side crypto helpers (node:crypto). */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { AppMode } from "./types";

export const sha256Hex = (input: string): string => createHash("sha256").update(input).digest("hex");

export const randomHex = (bytes = 16): string => randomBytes(bytes).toString("hex");

/** JSON with recursively sorted keys, so hashes do not depend on key order. */
export function canonicalJson(value: unknown): string {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .filter(([, x]) => x !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, x]) => [k, walk(x)]),
      );
    }
    return v;
  };
  return JSON.stringify(walk(value));
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export type IdKind = "att" | "proof" | "pp" | "chal" | "job" | "audit";

/**
 * Record ids. Demo ids are visibly prefixed: sim_ for attestation/proof/job,
 * demo_ for passports. Live ids carry no such prefix.
 */
export function newId(kind: IdKind, mode: AppMode): string {
  const body = randomHex(10);
  if (mode === "demo") {
    return kind === "pp" ? `demo_pp_${body}` : `sim_${kind}_${body}`;
  }
  return `${kind}_${body}`;
}

export const isDemoId = (id: string): boolean => id.startsWith("sim_") || id.startsWith("demo_");
