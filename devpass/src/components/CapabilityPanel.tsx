"use client";

import { CheckCircle2, Lock } from "lucide-react";
import { useSettings } from "./SettingsProvider";
import { ErrorState, LoadingBlock } from "./ui";
import type { CapabilityKey } from "@/lib/types";

const LABELS: Record<CapabilityKey, string> = {
  github: "GitHub data",
  zktlsAttestation: "zkTLS attestation",
  attestationVerification: "Attestation verification",
  dvc: "Primus DVC",
  zkvmProof: "zkVM proof generation",
  proofVerification: "Proof verification",
  passportIssuance: "Passport issuance",
  onchain: "Onchain",
};

export function CapabilityPanel({ compact = false }: { compact?: boolean }) {
  const { active, mode, capsError, reloadCaps } = useSettings();
  if (capsError) return <ErrorState message={`Could not load capabilities: ${capsError}`} onRetry={reloadCaps} />;
  if (!active) return <LoadingBlock label="Loading capabilities" />;
  const keys = Object.keys(LABELS) as CapabilityKey[];
  return (
    <ul className={compact ? "grid gap-2 sm:grid-cols-2" : "grid gap-3 sm:grid-cols-2"} aria-label={`Capabilities in ${mode} mode`}>
      {keys.map((k) => {
        const c = active[k];
        return (
          <li key={k} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-center gap-2">
              {c.available ? <CheckCircle2 className="h-4 w-4 text-mint" aria-hidden /> : <Lock className="h-4 w-4 text-amber-300" aria-hidden />}
              <span className="text-sm font-medium text-white">{LABELS[k]}</span>
              <span className={`ml-auto text-xs ${c.available ? (mode === "demo" ? "text-amber-200" : "text-mint") : "text-amber-300"}`}>
                {c.available ? (mode === "demo" ? "simulated" : "enabled") : "disabled"}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-400">{c.reason}</p>
            {!c.available && c.missingEnv.length > 0 && (
              <p className="mt-1.5 flex flex-wrap gap-1.5">
                {c.missingEnv.map((m) => (
                  <code key={m} className="mono rounded bg-black/30 px-1.5 py-0.5 text-amber-200">{m}</code>
                ))}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
