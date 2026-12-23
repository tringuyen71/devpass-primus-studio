import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ArchitectureDiagram } from "@/components/ArchitectureDiagram";
import { Card, PageHeader } from "@/components/ui";
import { CREDENTIALS } from "@/lib/credentials";
import { API_ROUTES, ENV_VARS, REFERENCES, THREATS } from "@/lib/docs-content";
import { emptyProfile } from "@/lib/empty-profile";
import { TIERS, computeScore } from "@/lib/scoring";

export const metadata: Metadata = { title: "Docs" };

const TOC = [
  ["overview", "Overview"], ["walkthrough", "Demo walkthrough"], ["architecture", "Architecture"], ["scoring", "Scoring formula"],
  ["credentials", "Credentials"], ["api", "API reference"], ["env", "Environment setup"], ["golive", "Going live"],
  ["security", "Security model"], ["references", "Official references"],
] as const;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-4">
      <h2 className="text-2xl font-semibold text-white">{title}</h2>
      {children}
    </section>
  );
}

const Code = ({ children }: { children: ReactNode }) => <code className="mono rounded bg-black/30 px-1.5 py-0.5 text-sky-100">{children}</code>;
const P = ({ children }: { children: ReactNode }) => <p className="max-w-3xl text-slate-300">{children}</p>;

export default function DocsPage() {
  const formulaSource = computeScore(emptyProfile(), new Date(0));
  return (
    <>
      <PageHeader title="Documentation" subtitle="Architecture, scoring, API, setup and security model for DevPass." />
      <div className="grid gap-10 lg:grid-cols-[13rem_1fr]">
        <nav aria-label="On this page" className="lg:sticky lg:top-6 lg:self-start">
          <ul className="flex flex-wrap gap-2 lg:flex-col lg:gap-1">
            {TOC.map(([id, label]) => (
              <li key={id}><a className="block rounded-lg px-3 py-2 text-sm text-slate-400 hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky" href={`#${id}`}>{label}</a></li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 space-y-14">
          <Section id="overview" title="Overview">
            <P>DevPass turns your GitHub history into a verifiable developer passport: a 0 to 1000 reputation score and six credentials. Primus zkTLS attests what GitHub returned, Primus DVC runs a zkVM program that computes the score privately, and the passport can be verified publicly by ID.</P>
            <P>It runs in two strictly separate modes. <strong className="text-white">Demo</strong> uses seeded sample data and simulated attestations, always labelled &quot;Demo: not verified&quot;. <strong className="text-white">Live</strong> uses real integrations only. If something is not configured, the action is disabled and the exact missing environment variables are shown. Live never falls back to fake success.</P>
          </Section>

          <Section id="walkthrough" title="Demo walkthrough">
            <ol className="list-decimal space-y-2 pl-5 text-slate-300">
              <li>Run <Code>bun install &amp;&amp; bun run dev</Code> with no environment variables. The app starts in Demo mode.</li>
              <li>Open <strong>Verification Center</strong> and use the account <Code>octo-demo</Code> (or any name: it yields deterministic sample data).</li>
              <li>Request the attestation, verify it, generate the proof, verify the proof, then issue the passport.</li>
              <li>Open <strong>My Passport</strong>, copy the share link, and paste the ID into <strong>Public Verification</strong>. The result reads &quot;Simulated: not verified&quot;.</li>
              <li>Switch to Live in <strong>Settings</strong> to see which capabilities are disabled and why.</li>
            </ol>
          </Section>

          <Section id="architecture" title="Architecture">
            <P>Each stage is a typed module under <Code>src/lib</Code>. Providers hide the Demo/Live difference: <Code>DemoProvider</Code> simulates and watermarks everything; <Code>LivePrimusProvider</Code> calls real services only when configured and otherwise throws <Code>capability_unavailable</Code>.</P>
            <ArchitectureDiagram />
            <Card>
              <h3 className="mb-2 text-base font-semibold text-white">What is confirmed and what is an adapter</h3>
              <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-300">
                <li>Attestation encoding and signer recovery are ported from <Code>zktls-js-sdk</Code> (<Code>encodeAttestation</Code>, <Code>verifyAttestation</Code>). Request signing mirrors its <Code>sign()</Code>.</li>
                <li>DVC calls use the REST endpoints in <Code>DVC-Demo</Code>: <Code>POST /submitTask</Code> (<Code>program_id</Code>, <Code>attestation_data</Code>) and <Code>GET /getResult?task_id=</Code>.</li>
                <li><strong className="text-white">Primary, backend path:</strong> the server runs the zkTLS session itself with <Code>@primuslabs/zktls-core-sdk</Code> (<Code>PrimusCoreTLS</Code>: <Code>init</Code>, <Code>generateRequestParams</Code>, <Code>startAttestation</Code>). It attests <Code>GET https://api.github.com/users/&#123;login&#125;</Code> (public, no GitHub auth) and reveals <Code>login</Code>, <Code>id</Code>, <Code>created_at</Code>, <Code>public_repos</Code> and <Code>followers</Code>. It needs only <Code>PRIMUS_APP_ID</Code> and <Code>PRIMUS_APP_SECRET</Code>: no template and no extension. The SDK runs in WASM mode here (a native addon is optional). Settings has a runtime check.</li>
                <li><strong className="text-white">Optional, extension path:</strong> the browser flow with <Code>@primuslabs/zktls-js-sdk</Code> and a template from the Primus console. It is blocked for GitHub today because template creation cannot capture GitHub fields, so it stays as a fallback only.</li>
                <li>Proof verification: how a DVC <Code>proof_fixture</Code> is verified is not confirmed from the references. <Code>PRIMUS_VERIFIER_ENDPOINT</Code> follows a DevPass adapter contract, not an official Primus API: <Code>POST /verify</Code> with <Code>{`{"proof","programId"}`}</Code> returning <Code>{`{"valid","publicOutputs"}`}</Code>. TODO: replace with the official path from <a className="text-sky underline" href="https://github.com/primus-labs/DVC-Demo" target="_blank" rel="noopener noreferrer">DVC-Demo</a>.</li>
                <li>The zkVM guest is not shipped as a Rust ELF. <Code>providers/guest.ts</Code> is the reference logic used for Demo and for the server-side recomputation that every Live proof is compared against.</li>
              </ul>
            </Card>
          </Section>

          <Section id="scoring" title="Scoring formula">
            <P>A pure, deterministic function (<Code>computeScore</Code>): same data and same date give the same score. Inputs are clamped to zero or more. Missing data counts as 0 and is listed as &quot;Insufficient data&quot;. Live mode never invents statistics.</P>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <caption className="sr-only">Score components</caption>
                <thead className="label-caps"><tr><th className="py-2 pr-4">Category</th><th className="pr-4">Component</th><th className="pr-4">Max</th><th>Formula</th></tr></thead>
                <tbody className="divide-y divide-white/10">
                  {formulaSource.categories.flatMap((c) => c.components.map((x, i) => (
                    <tr key={x.id}>
                      <td className="py-2 pr-4 font-medium text-white">{i === 0 ? `${c.label} (${c.max})` : ""}</td>
                      <td className="pr-4 text-slate-300">{x.label}<span className="block text-xs text-slate-500">{x.inputLabel}</span></td>
                      <td className="mono pr-4 text-slate-200">{x.max}</td>
                      <td className="mono text-slate-300">{x.formula}</td>
                    </tr>
                  )))}
                </tbody>
              </table>
            </div>
            <P>Component scores are rounded to integers, so the breakdown always sums exactly to the total. Maximum: 150 + 300 + 200 + 150 + 200 = 1000.</P>
            <ul className="grid gap-2 sm:grid-cols-3">
              {TIERS.map((t) => (<li key={t.id} className="glass px-3 py-2 text-sm"><span className="font-medium text-white">{t.label}</span> <span className="mono text-slate-400">{t.min} to {t.max}</span></li>))}
            </ul>
          </Section>

          <Section id="credentials" title="Credentials">
            <ul className="grid gap-3 md:grid-cols-2">
              {CREDENTIALS.map((c) => (
                <li key={c.id}><Card className="h-full !p-4"><h3 className="font-semibold text-white">{c.name}</h3><p className="mono mt-1 text-slate-300">{c.rule}</p><p className="mt-1 text-xs text-slate-500">{c.levels.map((l) => l.label).join(" · ")}</p></Card></li>
              ))}
            </ul>
            <P>Statuses: <Code>locked</Code> (threshold not met), <Code>eligible</Code> (computed from data), <Code>attested</Code> (verified attestation), <Code>verified</Code> (verified proof) and <Code>expired</Code>. In Live mode, <Code>verified</Code> requires a real verified proof. In Demo mode it is always labelled simulated.</P>
          </Section>

          <Section id="api" title="API reference">
            <P>Every error uses the envelope <Code>{`{"error":{"code","message"}}`}</Code>. Mutations need <Code>Content-Type: application/json</Code> and the header <Code>x-devpass-csrf: 1</Code>. A Live request without configuration returns HTTP 503 with <Code>capability_unavailable</Code> and <Code>missingEnv</Code>.</P>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <caption className="sr-only">API routes</caption>
                <thead className="label-caps"><tr><th className="py-2 pr-3">Method</th><th className="pr-3">Path</th><th className="pr-3">Summary</th><th>Rate</th></tr></thead>
                <tbody className="divide-y divide-white/10 align-top">
                  {API_ROUTES.map((r) => (
                    <tr key={r.method + r.path}>
                      <td className="mono py-2 pr-3 text-mint">{r.method}</td>
                      <td className="mono pr-3 text-slate-100">{r.path}</td>
                      <td className="pr-3 text-slate-300">{r.summary}{r.body && <code className="mono mt-1 block text-xs text-slate-500">{r.body}</code>}</td>
                      <td className="mono text-slate-400">{r.rate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section id="env" title="Environment setup">
            <P>Copy <Code>.env.example</Code> to <Code>.env.local</Code>. Demo mode needs nothing. Only <Code>NEXT_PUBLIC_*</Code> values reach the browser.</P>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <caption className="sr-only">Environment variables</caption>
                <thead className="label-caps"><tr><th className="py-2 pr-3">Variable</th><th className="pr-3">Scope</th><th className="pr-3">Enables</th><th>Where to get it</th></tr></thead>
                <tbody className="divide-y divide-white/10 align-top">
                  {ENV_VARS.map((v) => (
                    <tr key={v.name}><td className="mono py-2 pr-3 text-slate-100">{v.name}</td><td className="pr-3 text-slate-400">{v.scope}</td><td className="pr-3 text-slate-300">{v.enables}</td><td className="text-slate-400">{v.obtain}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section id="golive" title="Going-live checklist">
            <P>Already done: the Primus project <strong className="text-white">DevPass</strong> (type &quot;For Backend&quot;, projectId 2135749818297880576) exists and its public Application ID <Code>0xaccbf041…7cf9</Code> is built in as the default for <Code>PRIMUS_APP_ID</Code>. The backend attestation code is implemented and its runtime loads here. Live attestation stays disabled, and says so, until the Secret Key is supplied.</P>
            <ol className="list-decimal space-y-3 pl-5 text-slate-300">
              <li><strong className="text-white">REQUIRED: Secret Key.</strong> Copy the Secret Key from the Primus console (<a className="text-sky underline" href="https://dev.primuslabs.xyz" target="_blank" rel="noopener noreferrer">dev.primuslabs.xyz</a>; shown once, so store it in a password manager). Set it only as the server-only variable <Code>PRIMUS_APP_SECRET</Code>: in Arc Studio, open the workspace-level <Code>.env</Code> in the Code file tree, add the line <Code>PRIMUS_APP_SECRET=your-key</Code> and save (DevPass picks it up without a restart); on a deployment, use the host&apos;s secret or environment-variable settings. Never paste it in chat, never commit it, never prefix it <Code>NEXT_PUBLIC_</Code>.</li>
              <li><strong className="text-white">Verify.</strong> Open Settings. The Primus configuration shows the secret as present and the backend path as ready. Run the backend runtime check, then switch to Live, enter a real GitHub username and request an attestation in the Verification Center. It takes about 10 to 60 seconds and is then verified server-side.</li>
              <li><strong className="text-white">DVC (when Primus provides it).</strong> Obtain a DVC service endpoint and a program ID: run <Code>dvc-service</Code> from DVC-Demo or use the endpoint Primus gives you, upload your zkVM guest program, then set <Code>PRIMUS_DVC_ENDPOINT</Code> and <Code>PRIMUS_DVC_PROGRAM_ID</Code>. The guest must commit <Code>ProofPublicOutputs</Code> from <Code>src/lib/types.ts</Code>. Until then proof generation stays disabled.</li>
              <li><strong className="text-white">Proof verifier.</strong> Provide a verifier (adapter contract above) and set <Code>PRIMUS_VERIFIER_ENDPOINT</Code>, or replace the adapter in <Code>providers/live.ts</Code> with the official path.</li>
              <li>Optional: <Code>GITHUB_TOKEN</Code> (no scopes) for contribution calendar data. Optional and currently blocked for GitHub: the browser-extension path with <Code>PRIMUS_GITHUB_TEMPLATE_ID</Code>.</li>
              <li>Before real use: replace the in-memory store (<Code>src/lib/store.ts</Code>) with a database and add an issuer signing key so passports carry a real signature.</li>
            </ol>
            <P>With only the Secret Key set, Live attestation can run and be verified. Proofs and passports also need DVC and a verifier.</P>
          </Section>

          <Section id="netlify" title="Deploying to Netlify">
            <P>DevPass needs Netlify&apos;s Next.js runtime, because the API routes and the Primus SDK run on the server. The repository root is this app, and <Code>netlify.toml</Code> sets the build command, Node 22 and the runtime plugin.</P>
            <ol className="list-decimal space-y-2 pl-5 text-slate-300">
              <li>Import the Git repository in Netlify (Add new site, Import an existing project).</li>
              <li>Set environment variables: <Code>PRIMUS_APP_SECRET</Code> (secret, server-only) and optionally <Code>PRIMUS_APP_ID</Code>, <Code>NEXT_PUBLIC_APP_MODE</Code>, <Code>GITHUB_TOKEN</Code>, <Code>DEVPASS_ATTESTATION_BUDGET_MS</Code>.</li>
              <li>Deploy, then open Settings and confirm the backend path is ready.</li>
            </ol>
            <P><strong className="text-white">Limits.</strong> Netlify&apos;s synchronous functions stop at 60 seconds, so Live attestation runs inline within a 50 second budget and is marked failed, never faked, if it takes longer. The in-memory store does not survive cold starts or other instances, so lookups by ID can return &quot;not found&quot;. A database is required before real use.</P>
          </Section>

          <Section id="backend-hosting" title="Where the backend path can run">
            <P>Server-side attestation needs the server to open an outbound <strong className="text-white">WebSocket (wss)</strong> to the Primus algorithm node. If it cannot, the session fails with Primus error 10003 or 10004 (&quot;connect to pado error&quot;) a second or so after it starts. No setting in DevPass can fix a host that blocks that connection.</P>
            <ol className="list-decimal space-y-2 pl-5 text-slate-300">
              <li>Open Settings and press <strong className="text-white">Check Primus network</strong>. It tries wss and plain HTTPS from the host that runs DevPass and shows each result. A failed attestation also attaches this check automatically.</li>
              <li>If HTTPS works but every wss connection fails, run DevPass on a long-running host that allows outbound WebSockets (a VPS, Fly.io, Render or Railway): <Code>bun install</Code>, <Code>bun run build</Code>, <Code>bun run start</Code>, with <Code>PRIMUS_APP_SECRET</Code> set. There the attestation runs in the background and the page polls, with no 60 second function limit.</li>
              <li>Mode: <Code>PRIMUS_ATTESTATION_MODE</Code> is <Code>auto</Code> by default (proxytls first, mpctls on the next attempt after a connection failure, three attempts with backoff). Set <Code>proxytls</Code> or <Code>mpctls</Code> to force one model.</li>
              <li>The browser extension path (<Code>PRIMUS_GITHUB_TEMPLATE_ID</Code>) does not use the server connection, but it needs a GitHub template that Primus cannot capture yet.</li>
            </ol>
            <P>Primus also publishes <Code>@primuslabs/zktls-page-core-sdk</Code>, which runs the WASM in the visitor&apos;s own browser with a server-signed request. It needs cross-origin isolation headers and static WASM assets, and DevPass does not implement it yet.</P>
          </Section>

          <Section id="security" title="Security model">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <caption className="sr-only">Threat model</caption>
                <thead className="label-caps"><tr><th className="py-2 pr-4">Threat</th><th>Control</th></tr></thead>
                <tbody className="divide-y divide-white/10 align-top">
                  {THREATS.map((t) => (<tr key={t.threat}><td className="py-2.5 pr-4 font-medium text-white">{t.threat}</td><td className="text-slate-300">{t.control}</td></tr>))}
                </tbody>
              </table>
            </div>
            <P>Audit entries are recorded for every attestation, proof, passport and public verification attempt. Known limits: the in-memory store, the lack of an issuer signature, and that Demo mode proves nothing.</P>
          </Section>

          <Section id="references" title="Official references">
            <ul className="grid gap-3 sm:grid-cols-2">
              {REFERENCES.map((r) => (
                <li key={r.href}>
                  <a href={r.href} target="_blank" rel="noopener noreferrer" className="glass flex h-full items-start justify-between gap-3 p-4 transition hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky">
                    <span><span className="block font-medium text-white">{r.label}</span><span className="text-sm text-slate-400">{r.note}</span></span>
                    <ExternalLink className="mt-1 h-4 w-4 shrink-0 text-slate-500" aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </>
  );
}
