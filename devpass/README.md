# DevPass: The Verifiable Developer Passport

Prove your skills, not your identity. DevPass turns a GitHub account into a 0 to 1000 developer reputation score and six verifiable credentials, using Primus Labs zkTLS attestations and a zkVM computation (Primus DVC). Anyone can check a passport by ID.

Built with [Arc Studio](https://studio.arc.io). Powered by Primus Labs.

## Two strictly separate modes

| | Demo (default) | Live |
|---|---|---|
| GitHub data | Deterministic seeded sample, never real | Real public GitHub data, fetched server-side |
| Attestation / proof IDs | Prefixed `sim_` / `demo_` | Real records only |
| Badges | "Demo: not verified" everywhere | Only from a verified Primus attestation and proof |
| Missing configuration | Not applicable | "Live mode not configured" with exact missing env vars; issuance disabled |

Live mode never falls back to demo data and never fabricates an attestation, proof, signature or "verified" badge. No wallet, signing prompt or onchain transaction is involved anywhere.

## Pages

Home, Dashboard, Verification Center, My Passport, Credential Explorer, Public Verification, Proof Explorer (list and detail), Docs, Settings.

## Tech stack

Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 3, zod, viem (signature recovery), the Primus zkTLS core SDK (server) and JS SDK (optional browser path), Vitest.

## Development

Prerequisites: [Bun](https://bun.sh) 1.x (Node 20+ also works for running scripts).

```bash
bun install
bun run dev        # http://localhost:5173
bun run build      # production build
bun run start      # serve the production build
bun run test       # unit and API tests
bun run lint
bun run typecheck
bun run check      # lint + typecheck + tests
```

The app builds and runs fully in Demo mode with no environment variables.

### Demo walkthrough

1. `bun run dev`, open the Verification Center.
2. Use the sample account `octo-demo` (any name gives deterministic sample data).
3. Request attestation, verify it, generate the proof, verify the proof, issue the passport.
4. Open My Passport, copy the share link, paste the ID into Public Verification. The result reads "Simulated: not verified".
5. Switch to Live in Settings to see exactly which capabilities are disabled and why.

### Environment variables

Copy `.env.example` to `.env.local`. Secrets are server-only and never reach the browser. Only `NEXT_PUBLIC_*` values are public.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_APP_MODE` | Default mode: `demo` or `live`. |
| `GITHUB_TOKEN` | Optional. Contribution calendar data and higher GitHub rate limits. No scopes needed. |
| `PRIMUS_APP_ID` | Public Primus Application ID. Defaults to the DevPass project's ID. |
| `PRIMUS_APP_SECRET` | Server-only Secret Key of the Primus project. Enables Live attestation (backend path). |
| `PRIMUS_GITHUB_TEMPLATE_ID` | Optional. Only for the browser-extension fallback path. |
| `PRIMUS_ZKTLS_ENDPOINT` | Optional zkTLS service base URL (reserved). |
| `PRIMUS_ATTESTOR_ADDRESS` | Optional override of the attestor signer address. |
| `PRIMUS_DVC_ENDPOINT`, `PRIMUS_DVC_PROGRAM_ID` | DVC service and uploaded guest program. Enables proof generation. |
| `PRIMUS_VERIFIER_ENDPOINT` | Proof verifier service. Enables proof verification and passport issuance. |
| `DATABASE_URL` | Reserved. The shipped store is in memory. |

## Going-live checklist (manual configuration)

Already done: the Primus project "DevPass" (type "For Backend") exists, its public Application ID is the built-in default for `PRIMUS_APP_ID`, and the backend attestation code is implemented.

1. **Secret Key (required, the only thing missing for Live attestation).** Save the Secret Key from the Primus console (https://dev.primuslabs.xyz, shown once) and set it as the server-only variable `PRIMUS_APP_SECRET`. In Arc Studio, add the line `PRIMUS_APP_SECRET=...` to the workspace-level `.env` in the Code file tree (read without a restart). On a deployment, use the host's secret settings. Never paste it in chat or commit it.
2. **Check.** Settings shows the secret as present and the backend path as ready. Use the backend runtime check, switch to Live, and request an attestation in the Verification Center (about 10 to 60 seconds, then verified server-side).
3. **DVC (when Primus provides it).** Set `PRIMUS_DVC_ENDPOINT` and `PRIMUS_DVC_PROGRAM_ID` (see https://github.com/primus-labs/DVC-Demo). Until then proof generation stays disabled.
4. Provide a proof verifier and set `PRIMUS_VERIFIER_ENDPOINT`.
5. Optionally add `GITHUB_TOKEN`.
6. Before real use, replace the in-memory store with a database and add an issuer signing key.

The browser-extension path (`PRIMUS_GITHUB_TEMPLATE_ID`) is an optional fallback and is blocked for GitHub today, because the Primus console cannot capture GitHub fields into a template.

## Deploying to Netlify

DevPass is a full-stack Next.js app: its API routes and the Primus SDK run on the server, so it needs Netlify's Next.js runtime (not a static export). `netlify.toml` is included.

1. Push this folder as the root of a Git repository, then in Netlify choose Add new site, Import an existing project, and pick the repo. Netlify reads `netlify.toml` (build command `npm run build`, Node 22, the Next.js runtime plugin).
2. In Site configuration, Environment variables, add (names only here):
   - `PRIMUS_APP_SECRET`: the Secret Key from the Primus console. Mark it as a secret. Server-only.
   - `PRIMUS_APP_ID`: optional, the public Application ID (built-in default).
   - Optional: `NEXT_PUBLIC_APP_MODE=live` to open in Live by default (build-time, needs a redeploy), `GITHUB_TOKEN`, `DEVPASS_ATTESTATION_BUDGET_MS`, `PRIMUS_ATTESTATION_MODE`.
3. Deploy, open Settings, and check that the Primus configuration shows the secret present and the backend path ready.

Limits on Netlify, stated plainly:
- **Timeouts.** Netlify's synchronous functions stop at 60 seconds (not configurable). On serverless hosts DevPass therefore runs Live attestation inline: the request waits for the zkTLS session, verifies it server-side and answers, within a 50 second budget. If Primus needs longer, the attestation is marked failed with that reason. It is not faked or left pending. Whether a real session fits the budget has not been measured.
- **WASM start-up.** The Primus SDK waits only 5 seconds, hard-coded, for its WASM runtime, and fails on any second initialisation in the same process ("WASM module initialization timeout."). DevPass starts the runtime itself with a longer deadline, reuses one SDK session while the function instance stays warm, and the Verification Center warms it up when you open it in Live mode. A failed attestation reports the phase it failed in and its timings (no secrets). A cold instance can still be slow, and another instance may answer your next request, so a retry is sometimes needed.
- **Failure detail.** When the Primus SDK fails it often shows only "Undefined error" because it has no text for the real code. DevPass shows the real code, the algorithm's own description and per-stage status, the host/path/method and parse paths that were attested (never headers or secrets), and retries once on transient network errors. Open "Diagnostics" under a failed attestation.
- **In-memory store.** Records live in one function instance's memory and are lost on cold start, redeploy or when another instance answers. The page keeps a display-only copy of the last confirmed attestation, but public verification of a passport, proof or attestation by ID can fail with "not found" on Netlify. Add a database (`src/lib/store.ts`) before relying on it.
- **Proofs and passports** in Live still need `PRIMUS_DVC_ENDPOINT`, `PRIMUS_DVC_PROGRAM_ID` and `PRIMUS_VERIFIER_ENDPOINT`.
- **Rate limits** are per instance.

## Where the backend attestation can run
Server-side attestation needs the server to open an outbound WebSocket to the Primus algorithm node. A host that blocks it fails with Primus error 10003/10004 ("connect to pado error"), and no DevPass setting can fix that.

1. In Settings press **Check Primus network**: it tries WebSocket and HTTPS from the host and shows each result.
2. If HTTPS works but WebSockets fail, run DevPass on a long-running host that allows outbound WebSockets (VPS, Fly.io, Render, Railway): `bun install`, `bun run build`, `bun run start`, with `PRIMUS_APP_SECRET` set.
3. `PRIMUS_ATTESTATION_MODE` (default `auto`): proxytls first (the Primus default), mpctls (a different Primus endpoint) on the next attempt after a connection failure, three attempts with backoff. `proxytls` or `mpctls` force one model.
4. The browser extension path is the alternative, but needs a GitHub template that Primus cannot capture yet.

## Security model

Replay protection with single-use challenges (nonce, issued-at, expiry), burned attestation signatures, server-side signature and proof verification, strict subject binding (GitHub login and numeric id across attestation, proof and passport), freshness limits, no trust in client-supplied scores or "verified" flags (scores are recomputed), CSRF-conscious mutations, rate limits and input sanitising on every route, and an audit log of every verification attempt. The full threat model is in the in-app Docs.

Known limits: the store is in memory, passports carry an integrity digest rather than an issuer signature, and the official proof verification path is an adapter with a documented TODO.

## Official references

- https://github.com/primus-labs (DVC-Demo, DVC-Intro, zktls-demo, zktls-js-sdk, skills, zkTLS-contracts)
- https://docs-test.padolabs.org/build/developer-hub
- https://dev.primuslabs.xyz
