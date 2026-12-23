"use client";

import { FlaskConical, Radio, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { describeLiveStatus } from "@/lib/live-status";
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

  const status = describeLiveStatus(caps);
  const tone =
    status.level === "none"
      ? "border-rose-400/30 bg-rose-400/[0.07] text-rose-100"
      : status.level === "partial"
        ? "border-sky/30 bg-sky/[0.07] text-sky-100"
        : "border-mint/25 bg-mint/[0.06] text-mint";
  return (
    <div role="status" className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-sm sm:px-6 lg:px-10 ${tone}`}>
      {status.level === "none" ? <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden /> : <Radio className="h-4 w-4 shrink-0" aria-hidden />}
      <strong className="font-semibold">{status.title}</strong>
      <span className="opacity-80">{status.body}</span>
      <Link href="/settings" className="ml-auto underline underline-offset-2 hover:text-white">
        {status.level === "full" ? "Capabilities" : "See what is missing"}
      </Link>
    </div>
  );
}
