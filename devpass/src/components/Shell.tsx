"use client";

import clsx from "clsx";
import {
  BookOpen,
  FileSearch,
  Fingerprint,
  Gauge,
  Home,
  Library,
  Menu,
  ScanSearch,
  Settings,
  ShieldCheck,
  Stamp,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { installShareSync } from "@/lib/share";
import { ModeBanner } from "./ModeBanner";

const NAV = [
  { href: "/", label: "Home", icon: Home },
  { href: "/dashboard", label: "Dashboard", icon: Gauge },
  { href: "/verification", label: "Verification Center", icon: ShieldCheck },
  { href: "/passport", label: "My Passport", icon: Stamp },
  { href: "/credentials", label: "Credentials", icon: Library },
  { href: "/verify", label: "Public Verification", icon: ScanSearch },
  { href: "/proofs", label: "Proof Explorer", icon: FileSearch },
  { href: "/docs", label: "Docs", icon: BookOpen },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export function Logo() {
  return (
    <Link href="/" className="group inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky" aria-label="DevPass home">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky to-mint text-ink-950 shadow-glow">
        <Fingerprint className="h-5 w-5" aria-hidden />
      </span>
      <span className="font-display text-lg font-semibold text-white">DevPass</span>
    </Link>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <nav aria-label="Primary" className="flex flex-col gap-1">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky",
              active ? "bg-white/10 text-white" : "text-slate-400 hover:bg-white/5 hover:text-white",
            )}
          >
            <Icon className={clsx("h-[18px] w-[18px]", active && "text-mint")} aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();

  useEffect(() => {
    if (typeof window !== "undefined") installShareSync();
  }, []);
  useEffect(() => setOpen(false), [path]);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-mint focus:px-3 focus:py-2 focus:text-ink-950">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh flex-col justify-between border-r border-white/10 bg-ink-950/60 p-4 backdrop-blur-xl lg:flex">
        <div className="space-y-6">
          <div className="px-2 pt-2">
            <Logo />
          </div>
          <NavLinks />
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-slate-400">
          <p className="font-medium text-slate-200">Prove your skills, not your identity.</p>
          <p className="mt-1">Powered by Primus Labs zkTLS and DVC.</p>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/10 bg-ink-950/80 px-4 py-2.5 backdrop-blur-xl lg:hidden">
          <Logo />
          <button
            type="button"
            className="btn-ghost !px-3"
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </header>
        {open && (
          <div id="mobile-nav" className="border-b border-white/10 bg-ink-900/95 p-3 backdrop-blur-xl lg:hidden">
            <NavLinks onNavigate={() => setOpen(false)} />
          </div>
        )}
        <ModeBanner />
        <main id="main" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
          {children}
        </main>
        <footer className="mx-auto max-w-6xl px-4 pb-10 text-xs text-slate-500 sm:px-6 lg:px-10">
          DevPass is not affiliated with GitHub. Powered by Primus Labs. Demo data is simulated and never verified.
        </footer>
      </div>
    </div>
  );
}
