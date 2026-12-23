"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/client/api";
import type { AppMode, CapabilitiesResponse, CapabilityFlags } from "@/lib/types";

export interface Prefs {
  mode: AppMode;
  username: string;
  /** Reveal raw component inputs on the public passport. Off by default. */
  revealInputs: boolean;
  /** Remember the GitHub username in this browser. */
  rememberUsername: boolean;
}

interface SettingsContextValue extends Prefs {
  hydrated: boolean;
  setMode: (m: AppMode) => void;
  setUsername: (u: string) => void;
  setRevealInputs: (v: boolean) => void;
  setRememberUsername: (v: boolean) => void;
  caps: CapabilitiesResponse | null;
  capsError: string | null;
  /** Capability flags for the active mode (null until loaded). */
  active: CapabilityFlags | null;
  reloadCaps: () => void;
}

const KEY = "devpass.prefs.v1";
export const DEMO_USERNAME = "octo-demo";

const envMode: AppMode = process.env.NEXT_PUBLIC_APP_MODE === "live" ? "live" : "demo";
const DEFAULTS: Prefs = { mode: envMode, username: "", revealInputs: false, rememberUsername: true };

const Ctx = createContext<SettingsContextValue | null>(null);

/** Only non-secret preferences are stored, and only in localStorage. */
function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const p = JSON.parse(raw) as Partial<Prefs>;
    return {
      mode: p.mode === "live" ? "live" : p.mode === "demo" ? "demo" : DEFAULTS.mode,
      username: typeof p.username === "string" ? p.username.slice(0, 39) : "",
      revealInputs: p.revealInputs === true,
      rememberUsername: p.rememberUsername !== false,
    };
  } catch {
    return DEFAULTS;
  }
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [hydrated, setHydrated] = useState(false);
  const [caps, setCaps] = useState<CapabilitiesResponse | null>(null);
  const [capsError, setCapsError] = useState<string | null>(null);

  useEffect(() => {
    setPrefs(load());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const toStore: Prefs = { ...prefs, username: prefs.rememberUsername ? prefs.username : "" };
    localStorage.setItem(KEY, JSON.stringify(toStore));
  }, [prefs, hydrated]);

  const reloadCaps = useCallback(() => {
    setCapsError(null);
    api<CapabilitiesResponse>("/api/capabilities")
      .then(setCaps)
      .catch((e: Error) => setCapsError(e.message));
  }, []);

  useEffect(() => {
    reloadCaps();
  }, [reloadCaps]);

  const value = useMemo<SettingsContextValue>(
    () => ({
      ...prefs,
      hydrated,
      setMode: (mode) => setPrefs((p) => ({ ...p, mode })),
      setUsername: (username) => setPrefs((p) => ({ ...p, username: username.trim().replace(/^@/, "").slice(0, 39) })),
      setRevealInputs: (revealInputs) => setPrefs((p) => ({ ...p, revealInputs })),
      setRememberUsername: (rememberUsername) => setPrefs((p) => ({ ...p, rememberUsername })),
      caps,
      capsError,
      active: caps ? caps[prefs.mode] : null,
      reloadCaps,
    }),
    [prefs, hydrated, caps, capsError, reloadCaps],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSettings(): SettingsContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSettings must be used inside SettingsProvider");
  return v;
}

/** Username to act on: the saved one, or the sample in Demo mode. */
export function useEffectiveUsername(): string {
  const { username, mode } = useSettings();
  return username || (mode === "demo" ? DEMO_USERNAME : "");
}
