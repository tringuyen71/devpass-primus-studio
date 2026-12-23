"use client";

import { Check, Copy, ExternalLink, Fingerprint } from "lucide-react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import { useSettings } from "@/components/SettingsProvider";
import { Card, CopyHash, CredentialStatusBadge, EmptyState, LoadingBlock, ModeBadge, PageHeader, fmtDate } from "@/components/ui";
import { useFlowRecords } from "@/lib/client/hooks";
import { buildShareLink } from "@/lib/share";

function useShareLink(passportId: string | undefined) {
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    setLink(null);
    if (!passportId) return;
    let live = true;
    buildShareLink(`/verify?id=${encodeURIComponent(passportId)}`).then((l) => live && setLink(l)).catch(() => live && setLink(null));
    return () => {
      live = false;
    };
  }, [passportId]);
  return link;
}

export default function PassportPage() {
  const { mode, hydrated } = useSettings();
  const { passport, loading } = useFlowRecords();
  const link = useShareLink(passport?.id);
  const [copied, setCopied] = useState(false);

  return (
    <>
      <PageHeader title="My Passport" subtitle="Your verifiable developer passport. Share the link and anyone can check it." actions={<ModeBadge mode={mode} />} />
      {!hydrated || loading ? (
        <LoadingBlock label="Loading passport" />
      ) : !passport ? (
        <EmptyState
          title="No passport issued yet"
          body={`Complete the Verification Center steps in ${mode} mode to issue one. Passports from the other mode are kept separate.`}
          action={<Link href="/verification" className="btn-primary">Open Verification Center</Link>}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-5">
          <article className="relative overflow-hidden rounded-3xl border border-white/15 bg-gradient-to-br from-ink-700 via-ink-800 to-ink-900 p-7 shadow-glow lg:col-span-3" aria-label="Developer passport">
            <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-mint/15 blur-3xl" aria-hidden />
            {passport.simulated && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden>
                <span className="-rotate-12 select-none font-display text-6xl font-bold uppercase text-amber-300/[0.09] sm:text-7xl">Demo · simulated</span>
              </div>
            )}
            <div className="relative flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-sky to-mint text-ink-950"><Fingerprint className="h-6 w-6" aria-hidden /></span>
                <div>
                  <p className="label-caps">DevPass</p>
                  <p className="font-display text-xl font-semibold text-white">@{passport.subject.username}</p>
                </div>
              </div>
              <ModeBadge mode={passport.mode} simulated={passport.simulated} />
            </div>
            <div className="relative mt-8 flex flex-wrap items-end gap-x-8 gap-y-4">
              <div>
                <p className="label-caps">Reputation score</p>
                <p className="font-display text-6xl font-semibold tabular-nums text-white">{passport.score}<span className="text-2xl text-slate-500"> / 1000</span></p>
              </div>
              <div>
                <p className="label-caps">Tier</p>
                <p className="font-display text-3xl font-semibold text-mint">{passport.tier.label}</p>
              </div>
            </div>
            <ul className="relative mt-7 grid gap-2 sm:grid-cols-2" aria-label="Credentials">
              {passport.credentials.map((c) => (
                <li key={c.id} className="rounded-xl border border-white/10 bg-black/20 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-white">{c.name}</span>
                    <CredentialStatusBadge status={c.status} simulated={c.simulated} />
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{c.levelLabel ?? "Not reached"}</p>
                </li>
              ))}
            </ul>
            <dl className="relative mt-7 grid gap-3 border-t border-white/10 pt-5 text-sm sm:grid-cols-2">
              <div><dt className="label-caps">Issued</dt><dd className="text-slate-200">{fmtDate(passport.issuedAt)}</dd></div>
              <div><dt className="label-caps">Expires</dt><dd className="text-slate-200">{fmtDate(passport.expiresAt)}</dd></div>
              <div><dt className="label-caps">Passport ID</dt><dd><CopyHash value={passport.id} label="passport ID" /></dd></div>
              <div><dt className="label-caps">Integrity hash (sha-256)</dt><dd><CopyHash value={passport.integrityHash} label="integrity hash" /></dd></div>
            </dl>
          </article>

          <div className="space-y-6 lg:col-span-2">
            <Card>
              <h2 className="text-lg font-semibold text-white">Share</h2>
              <p className="mt-1 text-sm text-slate-400">Anyone with this link can run public verification. They see validity, freshness and subject binding, not your session.</p>
              {link ? (
                <>
                  <div className="mt-4 flex items-center gap-2">
                    <input readOnly aria-label="Public verification link" className="input mono" value={link} onFocus={(e) => e.currentTarget.select()} />
                    <button
                      type="button"
                      className="btn-ghost shrink-0 !px-3"
                      aria-label="Copy link"
                      onClick={async () => {
                        await navigator.clipboard.writeText(link);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1400);
                      }}
                    >
                      {copied ? <Check className="h-4 w-4 text-mint" /> : <Copy className="h-4 w-4" />}
                    </button>
                  </div>
                  <a href={link} target="_blank" rel="noopener noreferrer" className="btn-ghost mt-3 w-full">
                    Open link <ExternalLink className="h-4 w-4" aria-hidden />
                  </a>
                  <div className="mt-5 flex justify-center rounded-2xl bg-white p-4">
                    <QRCodeSVG value={link} size={156} level="M" title="QR code for the public verification link" />
                  </div>
                </>
              ) : (
                <p className="mt-4 text-sm text-slate-400" role="status">Preparing share link…</p>
              )}
              {passport.simulated && <p className="mt-4 rounded-lg border border-amber-400/25 bg-amber-400/5 p-3 text-xs text-amber-100">Demo passport: the link resolves only on this server while it is running and always reads &quot;simulated&quot;.</p>}
            </Card>
            <Card>
              <h2 className="text-lg font-semibold text-white">Privacy</h2>
              <p className="mt-1 text-sm text-slate-400">
                Raw inputs are {passport.disclosure.revealInputs ? "visible" : "hidden"} on the public passport. Change this in <Link href="/settings" className="text-sky underline">Settings</Link> before issuing.
              </p>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
