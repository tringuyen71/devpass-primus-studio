/** Static documentation data rendered by the Docs page. Keep in sync with the routes. */

export const REFERENCES = [
  { label: "primus-labs on GitHub", href: "https://github.com/primus-labs", note: "Organization index." },
  { label: "zktls-js-sdk", href: "https://github.com/primus-labs/zktls-js-sdk", note: "Browser SDK: generateRequestParams, sign, startAttestation, verifyAttestation." },
  { label: "zktls-demo", href: "https://github.com/primus-labs/zktls-demo", note: "Reference app using the zkTLS SDK." },
  { label: "DVC-Demo", href: "https://github.com/primus-labs/DVC-Demo", note: "Data Verification and Computation: dvc-service REST API, zkVM programs, prover." },
  { label: "DVC-Intro", href: "https://github.com/primus-labs/DVC-Intro", note: "Introduction to DVC." },
  { label: "zkTLS-contracts", href: "https://github.com/primus-labs/zkTLS-contracts", note: "Onchain verification contracts (not used by DevPass; no onchain transactions)." },
  { label: "skills", href: "https://github.com/primus-labs/skills", note: "Primus agent skills." },
  { label: "Developer Hub docs", href: "https://docs-test.padolabs.org/build/developer-hub", note: "How to create an app and attestation templates." },
  { label: "Primus Developer Hub", href: "https://dev.primuslabs.xyz", note: "Create your app ID, secret and template IDs here." },
] as const;

export interface ApiRoute {
  method: string;
  path: string;
  summary: string;
  body?: string;
  rate: string;
}

export const API_ROUTES: ApiRoute[] = [
  { method: "GET", path: "/api/health", summary: "Liveness and store type.", rate: "120/min" },
  { method: "GET", path: "/api/capabilities", summary: "Capability flags for demo and live, derived from server env. Exposes env var names only.", rate: "120/min" },
  { method: "GET", path: "/api/github/[username]?mode=", summary: "Profile, recomputed score and credential eligibility. Demo returns seeded sample data.", rate: "20/min" },
  { method: "POST", path: "/api/attestations", summary: "Start an attestation (issues challenge, nonce and expiry). Live also accepts attestationId + attestation to attach the browser zkTLS result.", body: '{ "mode": "demo|live", "username": "octocat" }', rate: "20/min" },
  { method: "GET", path: "/api/attestations?mode=&subject=", summary: "List attestations (profile snapshot and raw payload are never returned).", rate: "60/min" },
  { method: "GET", path: "/api/attestations/[id]", summary: "One attestation.", rate: "60/min" },
  { method: "POST", path: "/api/attestations/[id]/verify", summary: "Server-side verification. Returns every check. Consumes the single-use challenge on success.", rate: "20/min" },
  { method: "POST", path: "/api/proofs", summary: "Submit a verified attestation to DVC and create a proof record.", body: '{ "mode": "demo|live", "attestationId": "…" }', rate: "10/min" },
  { method: "GET", path: "/api/proofs?mode=&subject=", summary: "List proofs.", rate: "60/min" },
  { method: "GET", path: "/api/proofs/[id]", summary: "One proof. Polls the DVC task while pending.", rate: "60/min" },
  { method: "POST", path: "/api/proofs/[id]/verify", summary: "Verify the proof and compare public outputs with the server recomputation.", rate: "20/min" },
  { method: "POST", path: "/api/passports", summary: "Issue a passport from a verified proof. Score is recomputed; client score fields are ignored.", body: '{ "mode": "demo|live", "proofId": "…", "holder"?: "github:octocat", "revealInputs"?: false }', rate: "10/min" },
  { method: "GET", path: "/api/passports?mode=&subject=", summary: "List passports (public view, inputs redacted unless disclosed).", rate: "60/min" },
  { method: "GET", path: "/api/passports/[id]", summary: "One passport (public view).", rate: "60/min" },
  { method: "GET", path: "/api/verify?id=", summary: "Public verification by passport, proof or attestation ID. Read only.", rate: "30/min" },
  { method: "POST", path: "/api/verify", summary: "Same as GET, with a JSON body.", body: '{ "id": "demo_pp_…" }', rate: "30/min" },
  { method: "GET", path: "/api/audit?mode=", summary: "Recent audit entries (no IPs, no payloads).", rate: "60/min" },
];

export interface EnvVar {
  name: string;
  scope: "public" | "server-only";
  enables: string;
  obtain: string;
}

export const ENV_VARS: EnvVar[] = [
  { name: "NEXT_PUBLIC_APP_MODE", scope: "public", enables: "Default mode on first load (demo or live).", obtain: "Set to demo or live." },
  { name: "GITHUB_TOKEN", scope: "server-only", enables: "github: contribution calendar (GraphQL), higher rate limits.", obtain: "GitHub > Settings > Developer settings > Personal access tokens (no scopes needed)." },
  { name: "PRIMUS_APP_ID", scope: "server-only", enables: "zktlsAttestation (backend path). Defaults to the DevPass project's public Application ID (0xaccbf041…7cf9).", obtain: "Public value from dev.primuslabs.xyz. Optional override." },
  { name: "PRIMUS_APP_SECRET", scope: "server-only", enables: "zktlsAttestation (backend path: the server runs zkTLS and signs requests)", obtain: "Secret Key of the Primus project (shown once in the console). Add it to the workspace .env or your host's secret settings, never in chat or code." },
  { name: "PRIMUS_GITHUB_TEMPLATE_ID", scope: "server-only", enables: "OPTIONAL browser-extension path only. Not needed for the backend path.", obtain: "Primus console > My Templates (currently cannot capture GitHub fields)." },
  { name: "PRIMUS_ZKTLS_ENDPOINT", scope: "server-only", enables: "Optional zkTLS service base URL (reserved).", obtain: "docs-test.padolabs.org/build/developer-hub." },
  { name: "PRIMUS_ATTESTATION_MODE", scope: "server-only", enables: "Backend zkTLS model: auto (default), proxytls or mpctls.", obtain: "Optional. auto tries proxytls first, then mpctls after a connection failure." },
  { name: "PRIMUS_ATTESTOR_ADDRESS", scope: "server-only", enables: "attestationVerification: override of the attestor signer.", obtain: "Leave empty to use the production address from zktls-js-sdk." },
  { name: "PRIMUS_DVC_ENDPOINT", scope: "server-only", enables: "dvc, zkvmProof", obtain: "Run dvc-service from primus-labs/DVC-Demo or use the endpoint Primus provides." },
  { name: "PRIMUS_DVC_PROGRAM_ID", scope: "server-only", enables: "dvc, zkvmProof", obtain: "Returned by dvc-service /uploadProgram after uploading your guest program ELF." },
  { name: "PRIMUS_VERIFIER_ENDPOINT", scope: "server-only", enables: "proofVerification, passportIssuance", obtain: "Your verifier service implementing the DevPass adapter contract (below)." },
  { name: "DATABASE_URL", scope: "server-only", enables: "Reserved. The shipped store is in-memory.", obtain: "Your database provider, once you add a store adapter." },
];

export const THREATS = [
  { threat: "Replayed attestation", control: "Single-use challenge with nonce, issued-at and 10 minute expiry. The nonce is inside the signed request (additionParams). Each accepted signature hash is burned." },
  { threat: "Forged attestation or proof", control: "Live signatures are recovered server-side and compared with the Primus attestor address. Simulated signatures are only accepted in Demo mode. The verifier result is never trusted without the output comparison below." },
  { threat: "Client-supplied score or verified flag", control: "No such field is read. Scores are recomputed from the server-held snapshot. Proof public outputs must equal the server recomputation or the proof is rejected." },
  { threat: "Subject swap", control: "Attestation data login and numeric id must match the account (and the GitHub API id). The recipient is derived from challenge and account. Proof, attestation and passport holder must name the same account." },
  { threat: "Stale evidence", control: "Attestations older than 24 hours are rejected. Evidence expires after 30 days. Public verification reports stale after 7 days." },
  { threat: "Demo masquerading as Live", control: "Demo ids are prefixed sim_/demo_. Records carry a simulated flag that must match the mode. Live never accepts simulated evidence and never falls back to demo." },
  { threat: "Cross-site request forgery", control: "Mutations require application/json, a custom x-devpass-csrf header, and a matching Origin when present. No CORS headers are sent." },
  { threat: "Abuse and injection", control: "Per-client rate limits on every route, strict zod validation, 64 KB body cap, sanitized usernames and ids, no raw error leakage." },
  { threat: "Secret leakage", control: "Secrets are read only on the server. The capabilities API exposes env var names, not values. Nothing secret is stored in the browser or logged." },
];
