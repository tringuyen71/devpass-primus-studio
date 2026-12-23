"use client";

import { CheckCircle2, CircleSlash } from "lucide-react";
import { useSettings } from "./SettingsProvider";
import { LoadingBlock } from "./ui";

function Row({ label, ok, detail, env }: { label: string; ok: boolean; detail: string; env?: string }) {
  return (
    <li className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-mint" aria-label="present" /> : <CircleSlash className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-label="absent" />}
      <div className="min-w-0">
        <p className="text-sm font-medium text-white">{label}</p>
        <p className="text-xs text-slate-400">{detail}</p>
        {env && !ok && <code className="mono mt-1 inline-block rounded bg-black/30 px-1.5 py-0.5 text-amber-200">{env}</code>}
      </div>
    </li>
  );
}

/** Shows what is configured on the server. Booleans and a masked public id only. */
export function ConfigStatusPanel() {
  const { caps } = useSettings();
  if (!caps) return <LoadingBlock label="Loading configuration" />;
  const c = caps.config;
  return (
    <div className="space-y-3">
      <ul className="grid gap-3 sm:grid-cols-2" aria-label="Primus configuration">
        <Row
          label="Primus Application ID"
          ok={c.primus.appId.configured}
          detail={c.primus.appId.masked ? `${c.primus.appId.masked} (${c.primus.appId.source === "env" ? "from PRIMUS_APP_ID" : "DevPass default, public"})` : "Not set"}
          env="PRIMUS_APP_ID"
        />
        <Row label="Primus Secret Key" ok={c.primus.appSecretPresent} detail={c.primus.appSecretPresent ? "Present on the server (value never shown)." : "Absent. Live attestation cannot sign requests."} env="PRIMUS_APP_SECRET" />
        <Row label="Backend attestation path (primary)" ok={c.primus.paths.backend.ready} detail={c.primus.paths.backend.ready ? "Ready: app id and secret present. The server runs zkTLS with @primuslabs/zktls-core-sdk." : `Needs ${c.primus.paths.backend.missingEnv.join(" and ")}.`} env={c.primus.paths.backend.missingEnv[0]} />
        <Row label="zkTLS mode" ok detail={`PRIMUS_ATTESTATION_MODE=${c.runtime.attestationMode}${c.runtime.attestationMode === "auto" ? " (proxytls first, the Primus default; mpctls, a different Primus endpoint, on the next attempt after a connection failure)" : ""}. Runs ${c.runtime.attestationExecution === "inline" ? `inline, up to ${c.runtime.inlineBudgetSeconds} s per request` : "in the background"}.`} />
        <Row label="GitHub template ID (optional)" ok={c.primus.templatePresent} detail={c.primus.templatePresent ? "Present. Only used by the optional browser-extension path." : "Absent. Only the optional browser-extension path needs it."} />
        <Row label="DVC service" ok={c.dvc.configured} detail={c.dvc.configured ? "Endpoint and program ID present." : `Endpoint ${c.dvc.endpointPresent ? "present" : "absent"}, program ID ${c.dvc.programIdPresent ? "present" : "absent"}.`} env={!c.dvc.endpointPresent ? "PRIMUS_DVC_ENDPOINT" : "PRIMUS_DVC_PROGRAM_ID"} />
        <Row label="Proof verifier" ok={c.verifier.endpointPresent} detail={c.verifier.endpointPresent ? "Endpoint present." : "Absent. Live proofs stay unverified."} env="PRIMUS_VERIFIER_ENDPOINT" />
        <Row label="GitHub token" ok={c.github.tokenPresent} detail={c.github.tokenPresent ? "Present." : "Optional. Without it, contribution calendar data is insufficient."} env="GITHUB_TOKEN" />
      </ul>
      <p className="text-xs text-slate-500">
        Attestor signer {c.primus.attestor.address} ({c.primus.attestor.isDefault ? "Primus production default" : "overridden by PRIMUS_ATTESTOR_ADDRESS"}).
      </p>
    </div>
  );
}
