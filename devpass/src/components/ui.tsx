"use client";

import { AlertTriangle, Check, CheckCircle2, Circle, Copy, Info, Loader2, Lock, XCircle } from "lucide-react";
import clsx from "clsx";
import { useState, type ReactNode } from "react";
import type { AppMode, CredentialStatus, StepState } from "@/lib/types";

export function Card({ className, children, strong }: { className?: string; children: ReactNode; strong?: boolean }) {
  return <section className={clsx(strong ? "glass-strong" : "glass", "p-5 sm:p-6", className)}>{children}</section>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-semibold text-white sm:text-4xl">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-slate-400">{subtitle}</p>}
      </div>
      {actions}
    </header>
  );
}

/** Mode badge. Demo is always labelled "not verified". */
export function ModeBadge({ mode, simulated }: { mode: AppMode; simulated?: boolean }) {
  const demo = mode === "demo" || simulated;
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase",
        demo ? "border-amber-400/40 bg-amber-400/10 text-amber-200" : "border-mint/40 bg-mint/10 text-mint",
      )}
      style={{ letterSpacing: "0.06em" }}
    >
      <span className={clsx("h-1.5 w-1.5 rounded-full", demo ? "bg-amber-300" : "bg-mint")} aria-hidden />
      {demo ? "Demo: not verified" : "Live"}
    </span>
  );
}

const STEP_STYLE: Record<StepState, { cls: string; label: string; icon: ReactNode }> = {
  idle: { cls: "border-white/15 text-slate-300 bg-white/5", label: "Idle", icon: <Circle className="h-3.5 w-3.5" /> },
  pending: { cls: "border-sky/40 text-sky bg-sky/10", label: "Pending", icon: <Loader2 className="h-3.5 w-3.5 animate-spin" /> },
  success: { cls: "border-mint/40 text-mint bg-mint/10", label: "Success", icon: <CheckCircle2 className="h-3.5 w-3.5" /> },
  failed: { cls: "border-rose-400/40 text-rose-300 bg-rose-400/10", label: "Failed", icon: <XCircle className="h-3.5 w-3.5" /> },
  unavailable: { cls: "border-amber-400/40 text-amber-200 bg-amber-400/10", label: "Unavailable", icon: <Lock className="h-3.5 w-3.5" /> },
};

export function StepBadge({ state, simulated }: { state: StepState; simulated?: boolean }) {
  const s = STEP_STYLE[state];
  return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium", s.cls)}>
      {s.icon}
      {s.label}
      {simulated && state === "success" ? " (simulated)" : ""}
    </span>
  );
}

const CRED_STYLE: Record<CredentialStatus, string> = {
  locked: "border-white/15 bg-white/5 text-slate-400",
  eligible: "border-sky/40 bg-sky/10 text-sky",
  attested: "border-violet-300/40 bg-violet-300/10 text-violet-200",
  verified: "border-mint/40 bg-mint/10 text-mint",
  expired: "border-rose-400/40 bg-rose-400/10 text-rose-300",
};

export function CredentialStatusBadge({ status, simulated }: { status: CredentialStatus; simulated?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize", CRED_STYLE[status])}>
      {status === "verified" && <Check className="h-3 w-3" />}
      {status === "locked" && <Lock className="h-3 w-3" />}
      {status}
      {simulated ? " · simulated" : ""}
    </span>
  );
}

export function truncateMiddle(v: string, head = 8, tail = 6): string {
  return v.length <= head + tail + 1 ? v : `${v.slice(0, head)}…${v.slice(-tail)}`;
}

/** Truncated monospace value with an accessible copy button. */
export function CopyHash({ value, label, head = 10, tail = 6 }: { value: string | null | undefined; label?: string; head?: number; tail?: number }) {
  const [copied, setCopied] = useState(false);
  if (!value) return <span className="mono text-slate-500">none</span>;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      <code className="mono truncate rounded-md bg-black/30 px-1.5 py-0.5 text-slate-200" title={value}>
        {truncateMiddle(value, head, tail)}
      </code>
      <button
        type="button"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky"
        aria-label={`Copy ${label ?? "value"}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          } catch {
            setCopied(false);
          }
        }}
      >
        {copied ? <Check className="h-4 w-4 text-mint" /> : <Copy className="h-4 w-4" />}
      </button>
    </span>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-white/15 px-6 py-12 text-center">
      <Info className="h-6 w-6 text-slate-500" aria-hidden />
      <h3 className="text-lg font-medium text-white">{title}</h3>
      <p className="max-w-md text-sm text-slate-400">{body}</p>
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry, missingEnv }: { message: string; onRetry?: () => void; missingEnv?: string[] }) {
  return (
    <div role="alert" className="rounded-2xl border border-rose-400/30 bg-rose-400/5 p-4 text-sm">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" aria-hidden />
        <div className="space-y-2">
          <p className="text-rose-100">{message}</p>
          {missingEnv && missingEnv.length > 0 && (
            <p className="text-slate-300">
              Missing environment variables: {missingEnv.map((m) => <code key={m} className="mono mr-1 rounded bg-black/30 px-1.5 py-0.5">{m}</code>)}
            </p>
          )}
          {onRetry && (
            <button type="button" className="btn-ghost" onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("skeleton rounded-xl", className)} aria-hidden />;
}

export function LoadingBlock({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-6 w-1/3" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-6 w-2/3" />
    </div>
  );
}

export function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="label-caps block">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function Toggle({ checked, onChange, label, description, id }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; id: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div>
        <label htmlFor={id} className="text-sm font-medium text-white">
          {label}
        </label>
        {description && <p className="mt-0.5 text-xs text-slate-400">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={clsx(
          "relative h-7 w-12 shrink-0 rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950",
          checked ? "border-mint/50 bg-mint/30" : "border-white/20 bg-white/10",
        )}
      >
        <span className={clsx("absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all", checked ? "left-6" : "left-0.5")} />
      </button>
    </div>
  );
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "n/a";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "n/a" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
