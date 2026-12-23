import { ArrowDown, ArrowRight } from "lucide-react";
import { Fragment } from "react";

export const PIPELINE = [
  { id: "github", title: "GitHub data", body: "Public profile and activity, fetched server-side.", module: "providers/github.ts", trust: "Untrusted input" },
  { id: "zktls", title: "Primus zkTLS attestation", body: "The server runs a zkTLS session with the Primus core SDK that proves the GitHub API response, signed by Primus attestors.", module: "primus/attestation.ts", trust: "Cryptographic" },
  { id: "attverify", title: "Attestation verification", body: "Signature, nonce, freshness and subject binding checked on the server.", module: "services/attestations.ts", trust: "Server enforced" },
  { id: "dvc", title: "Primus DVC", body: "Verified data is submitted to a Data Verification and Computation task.", module: "providers/live.ts", trust: "Primus service" },
  { id: "zkvm", title: "zkVM guest program", body: "Computes the score and credential predicates privately. Only results are committed.", module: "providers/guest.ts", trust: "Private compute" },
  { id: "proof", title: "Proof generation", body: "The prover emits a proof and public outputs for this exact attestation.", module: "services/proofs.ts", trust: "Cryptographic" },
  { id: "proofverify", title: "Proof verification", body: "Proof is checked and public outputs are compared with a server recomputation.", module: "services/proofs.ts", trust: "Server enforced" },
  { id: "passport", title: "Passport issuance", body: "A passport is issued only from a verified proof and attestation.", module: "services/passports.ts", trust: "Server enforced" },
  { id: "public", title: "Public verification", body: "Anyone can check a passport, proof or attestation ID. Validity is never assumed.", module: "services/verify.ts", trust: "Read only" },
] as const;

export function ArchitectureDiagram() {
  return (
    <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="DevPass verification pipeline">
      {PIPELINE.map((s, i) => (
        <Fragment key={s.id}>
          <li className="glass relative flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between">
              <span className="mono flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-sky/30 to-mint/30 text-xs font-semibold text-white">{i + 1}</span>
              <span className="label-caps">{s.trust}</span>
            </div>
            <h3 className="text-base font-semibold text-white">{s.title}</h3>
            <p className="text-sm text-slate-400">{s.body}</p>
            <code className="mono mt-auto text-[11px] text-sky/80">src/lib/{s.module}</code>
            {i < PIPELINE.length - 1 && (
              <>
                <ArrowRight className="absolute -right-3.5 top-1/2 hidden h-5 w-5 -translate-y-1/2 text-mint/70 lg:block [&:nth-child(3n)]:hidden" aria-hidden />
                <ArrowDown className="absolute -bottom-3.5 left-1/2 h-5 w-5 -translate-x-1/2 text-mint/70 sm:hidden" aria-hidden />
              </>
            )}
          </li>
        </Fragment>
      ))}
    </ol>
  );
}
