/**
 * SERVER ONLY. Reads allow-listed variables from the workspace-level `.env`
 * (one directory above this project), so a secret can be added through the
 * editor's file tree instead of chat, and be picked up without a restart.
 *
 * Only the keys below are ever copied, real process env always wins, and values
 * are never logged or returned anywhere except into `readEnv()`.
 */
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

const ALLOWED = new Set([
  "NEXT_PUBLIC_APP_MODE",
  "GITHUB_TOKEN",
  "PRIMUS_APP_ID",
  "PRIMUS_APP_SECRET",
  "PRIMUS_GITHUB_TEMPLATE_ID",
  "PRIMUS_ZKTLS_ENDPOINT",
  "PRIMUS_ATTESTOR_ADDRESS",
  "PRIMUS_DVC_ENDPOINT",
  "PRIMUS_DVC_PROGRAM_ID",
  "PRIMUS_VERIFIER_ENDPOINT",
]);

/** Parses KEY=VALUE lines. Handles quotes, `export`, comments. Pure, for tests. */
export function parseEnvText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"') && v.length >= 2) || (v.startsWith("'") && v.endsWith("'") && v.length >= 2)) {
      v = v.slice(1, -1);
    } else {
      v = v.replace(/\s+#.*$/, "");
    }
    out[m[1]] = v;
  }
  return out;
}

let cache: { file: string; mtimeMs: number; values: Record<string, string> } | null = null;

function parentEnvValues(): Record<string, string> {
  if (process.env.DEVPASS_DISABLE_ENV_FILE === "1") return {};
  // Hosted deployments use real environment variables only; never read a file there.
  if (process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.VERCEL) return {};
  const file = path.resolve(process.cwd(), "..", ".env");
  try {
    const { mtimeMs } = statSync(file);
    if (cache && cache.file === file && cache.mtimeMs === mtimeMs) return cache.values;
    const parsed = parseEnvText(readFileSync(file, "utf8"));
    const values: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) if (ALLOWED.has(k) && v.trim() !== "") values[k] = v;
    cache = { file, mtimeMs, values };
    return values;
  } catch {
    return {};
  }
}

/** process.env plus allow-listed workspace `.env` values. process.env wins. */
export function serverEnvSource(): Record<string, string | undefined> {
  return { ...parentEnvValues(), ...process.env };
}
