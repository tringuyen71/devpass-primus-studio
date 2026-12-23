import { ArrowRight, EyeOff, Fingerprint, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { ArchitectureDiagram } from "@/components/ArchitectureDiagram";
import { Card } from "@/components/ui";
import { CREDENTIALS } from "@/lib/credentials";
import { TIERS } from "@/lib/scoring";

const STEPS = [
  { icon: Fingerprint, title: "Connect GitHub", body: "Enter your username. DevPass reads public data only and never asks for a wallet or a password." },
  { icon: ShieldCheck, title: "Attest with Primus zkTLS", body: "A zkTLS session proves what GitHub's API returned, without sharing your session or credentials." },
  { icon: EyeOff, title: "Compute privately", body: "A zkVM program turns that data into a score and credential claims. Raw stats stay hidden." },
  { icon: Sparkles, title: "Share your passport", body: "Get a passport anyone can verify by ID, with freshness and subject binding shown honestly." },
];

const TIER_TONE = ["text-slate-300", "text-sky", "text-sky", "text-mint", "text-mint", "text-white"];

export default function HomePage() {
  return (
    <div className="space-y-16">
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.06] to-white/[0.01] p-8 sm:p-12">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-mint/20 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-sky/20 blur-3xl" aria-hidden />
        <p className="label-caps mb-4 text-mint">The Verifiable Developer Passport</p>
        <h1 className="relative max-w-3xl text-4xl font-semibold leading-[1.05] text-white sm:text-6xl">
          Prove your skills, <span className="bg-gradient-to-r from-sky to-mint bg-clip-text text-transparent">not your identity.</span>
        </h1>
        <p className="relative mt-5 max-w-xl text-lg text-slate-300">
          A 0 to 1000 developer reputation score and verifiable credentials built from your GitHub history, attested with zkTLS and computed privately in a zkVM.
        </p>
        <div className="relative mt-8 flex flex-wrap items-center gap-3">
          <Link href="/verification" className="btn-primary">
            Open Verification Center <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          <Link href="/docs" className="btn-ghost">
            Read the docs
          </Link>
          <span className="text-xs text-slate-400">Powered by Primus Labs</span>
        </div>
      </section>

      <section aria-labelledby="how">
        <h2 id="how" className="mb-6 text-2xl font-semibold text-white">How it works</h2>
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(({ icon: Icon, title, body }, i) => (
            <li key={title}>
              <Card className="h-full">
                <div className="mb-4 flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-mint/10 text-mint"><Icon className="h-5 w-5" aria-hidden /></span>
                  <span className="mono text-slate-500">0{i + 1}</span>
                </div>
                <h3 className="text-lg font-semibold text-white">{title}</h3>
                <p className="mt-2 text-sm text-slate-400">{body}</p>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="arch">
        <h2 id="arch" className="mb-2 text-2xl font-semibold text-white">Architecture</h2>
        <p className="mb-6 max-w-2xl text-slate-400">Nine stages, each a typed module. The server recomputes everything it trusts: no client-supplied score or &quot;verified&quot; flag is ever accepted.</p>
        <ArchitectureDiagram />
      </section>

      <section aria-labelledby="creds">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <h2 id="creds" className="text-2xl font-semibold text-white">Credentials</h2>
          <Link href="/credentials" className="text-sm text-sky underline-offset-4 hover:underline">Browse the catalog</Link>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {CREDENTIALS.map((c) => (
            <li key={c.id}>
              <Card className="h-full">
                <h3 className="text-lg font-semibold text-white">{c.name}</h3>
                <p className="mt-1 text-sm text-slate-400">{c.description}</p>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {c.levels.map((l) => (
                    <li key={l.level} className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-slate-200">{l.label}</li>
                  ))}
                </ul>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="tiers">
        <h2 id="tiers" className="mb-6 text-2xl font-semibold text-white">Reputation tiers</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {TIERS.map((t, i) => (
            <li key={t.id} className="glass p-4">
              <p className={`font-display text-lg font-semibold ${TIER_TONE[i]}`}>{t.label}</p>
              <p className="mono mt-1 text-slate-400">{t.min} to {t.max}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="glass-strong flex flex-wrap items-center justify-between gap-4 p-8">
        <div>
          <h2 className="text-2xl font-semibold text-white">Ready to build your passport?</h2>
          <p className="mt-1 text-slate-400">Start in Demo mode with sample data, or configure Live mode for real attestations.</p>
        </div>
        <Link href="/verification" className="btn-primary">
          Go to Verification Center <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </section>
    </div>
  );
}
