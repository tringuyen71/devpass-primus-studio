"use client";

import type { ScoreBreakdown } from "@/lib/types";

/** Semi-circular gauge. Draws exactly the score it is given. */
export function ScoreGauge({ score, tierLabel, size = 260 }: { score: number; tierLabel: string; size?: number }) {
  const r = 100;
  const c = Math.PI * r;
  const pct = Math.min(1, Math.max(0, score / 1000));
  return (
    <figure className="relative mx-auto" style={{ width: size, maxWidth: "100%" }} aria-label={`Reputation score ${score} out of 1000, tier ${tierLabel}`}>
      <svg viewBox="0 0 240 140" className="w-full" role="img" aria-hidden>
        <defs>
          <linearGradient id="gauge" x1="0" x2="1">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#53E6B5" />
          </linearGradient>
          <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <path d="M 20 120 A 100 100 0 0 1 220 120" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="16" strokeLinecap="round" />
        <path
          d="M 20 120 A 100 100 0 0 1 220 120"
          fill="none"
          stroke="url(#gauge)"
          strokeWidth="16"
          strokeLinecap="round"
          strokeDasharray={`${c * pct} ${c}`}
          filter="url(#glow)"
          style={{ transition: "stroke-dasharray 700ms cubic-bezier(.2,.8,.2,1)" }}
        />
      </svg>
      <figcaption className="absolute inset-x-0 bottom-1 text-center">
        <div className="font-display text-5xl font-semibold tabular-nums text-white">{score}</div>
        <div className="label-caps mt-1">of 1000 · {tierLabel}</div>
      </figcaption>
    </figure>
  );
}

export function BreakdownBars({ breakdown }: { breakdown: ScoreBreakdown }) {
  return (
    <ul className="space-y-4">
      {breakdown.categories.map((c) => {
        const pct = c.max === 0 ? 0 : (c.score / c.max) * 100;
        return (
          <li key={c.id}>
            <div className="mb-1.5 flex items-baseline justify-between text-sm">
              <span className="font-medium text-white">{c.label}</span>
              <span className="mono text-slate-300">
                {c.score} / {c.max}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={c.score} aria-valuemin={0} aria-valuemax={c.max} aria-label={`${c.label} score`}>
              <div className="h-full rounded-full bg-gradient-to-r from-sky to-mint" style={{ width: `${pct}%`, transition: "width 600ms ease" }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
