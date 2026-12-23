"use client";

import clsx from "clsx";
import type { ReactNode } from "react";
import type { StepState } from "@/lib/types";
import { StepBadge } from "./ui";

export function StepCard({
  n,
  title,
  state,
  simulated,
  description,
  unavailableReason,
  children,
}: {
  n: number;
  title: string;
  state: StepState;
  simulated?: boolean;
  description: string;
  unavailableReason?: string;
  children?: ReactNode;
}) {
  return (
    <li
      aria-label={`Step ${n}: ${title}`}
      className={clsx(
        "glass p-5",
        state === "success" && "border-mint/25",
        state === "failed" && "border-rose-400/30",
        state === "unavailable" && "border-amber-400/25",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex gap-4">
          <span className="mono flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-sm font-semibold text-white">{n}</span>
          <div>
            <h3 className="text-lg font-semibold text-white">{title}</h3>
            <p className="mt-0.5 text-sm text-slate-400">{description}</p>
          </div>
        </div>
        <StepBadge state={state} simulated={simulated} />
      </div>
      {state === "unavailable" && unavailableReason && (
        <p className="mt-3 rounded-lg border border-amber-400/25 bg-amber-400/5 px-3 py-2 text-sm text-amber-100">{unavailableReason}</p>
      )}
      {children && <div className="mt-4 space-y-3 pl-0 sm:pl-[3.25rem]">{children}</div>}
    </li>
  );
}
