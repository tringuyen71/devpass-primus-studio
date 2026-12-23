"use client";

import { FlaskConical, Radio, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useSettings } from "./SettingsProvider";

/** Persistent banner so the user always knows which mode they are in. */
export function ModeBanner() {
  const { mode, caps, hydrated } = useSettings();
  if (!hydrated) return <div className="h-10 border-b border-white/10" aria-hidden />;

  if (mode === "demo") {
    return (
      <div role="status" className="demo-stripes flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-400/25 bg-amber-400/[0.06] px-4 py-2 text-sm text-amber-100 sm:px-6 lg:px-10">
        <FlaskConical className="h-4 w-4 shrink-0" aria-hidden />
        <strong className="font-semibold">DEMO MODE</strong>
        <span className="text-amber-100/80">Seeded sample data and simulated attestations. Nothing here is verified by Primus or GitHub.</span>
        <Link href="/settings" className="ml-auto underline underline-offset-2 hover:text-white">
          Switch mode
        </Link>
      </div>
    );
  }

  const configured = caps?.liveConfigured ?? false;
  return (
    <div
      role="status"
      className={
        configured
          ? "flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-mint/25 bg-mint/[0.06] px-4 py-2 text-sm text-mint sm:px-6 lg:px-10"
          : "flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-rose-400/30 bg-rose-400/[0.07] px-4 py-2 text-sm text-rose-100 sm:px-6 lg:px-10"
      }
    >
      {configured ? <Radio className="h-4 w-4 shrink-0" aria-hidden /> : <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />}
      <strong className="font-semibold">{configured ? "LIVE MODE" : "LIVE MODE NOT CONFIGURED"}</strong>
      <span className="opacity-80">
        {configured ? "Real integrations only. Nothing is simulated." : "Attestation, proof and passport issuance are disabled until the server is configured."}
      </span>
      <Link href="/settings" className="ml-auto underline underline-offset-2 hover:text-white">
        {configured ? "Capabilities" : "See what is missing"}
      </Link>
    </div>
  );
}
