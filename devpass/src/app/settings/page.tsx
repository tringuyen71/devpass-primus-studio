"use client";

import { describeLiveStatus } from "@/lib/live-status";
import { FlaskConical, Radio } from "lucide-react";
import { useEffect, useState } from "react";
import { CapabilityPanel } from "@/components/CapabilityPanel";
import { ConfigStatusPanel } from "@/components/ConfigStatusPanel";
import { RuntimeCheck } from "@/components/RuntimeCheck";
import { useSettings } from "@/components/SettingsProvider";
import { Card, ErrorState, Field, ModeBadge, PageHeader, Toggle } from "@/components/ui";
import { USERNAME_RE } from "@/lib/username";

export default function SettingsPage() {
  const s = useSettings();
  const [draft, setDraft] = useState("");
  useEffect(() => setDraft(s.username), [s.username, s.hydrated]);
  const valid = draft === "" || USERNAME_RE.test(draft.replace(/^@/, ""));

  return (
    <>
      <PageHeader title="Settings" subtitle="Preferences are stored in this browser only (localStorage). No secrets are ever stored or sent from here." actions={<ModeBadge mode={s.mode} />} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-1 text-lg font-semibold text-white">Mode</h2>
          <p className="mb-4 text-sm text-slate-400">Demo uses seeded sample data and simulated attestations. Live uses real integrations only and disables anything that is not configured.</p>
          <div role="radiogroup" aria-label="Mode" className="grid gap-3 sm:grid-cols-2">
            {([
              { id: "demo", title: "Demo", body: "Simulated. Never verified.", icon: FlaskConical },
              { id: "live", title: "Live", body: "Real or unavailable.", icon: Radio },
            ] as const).map(({ id, title, body, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={s.mode === id}
                onClick={() => s.setMode(id)}
                className={`rounded-xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky ${s.mode === id ? (id === "demo" ? "border-amber-400/50 bg-amber-400/10" : "border-mint/50 bg-mint/10") : "border-white/15 hover:bg-white/5"}`}
              >
                <Icon className={`h-5 w-5 ${id === "demo" ? "text-amber-300" : "text-mint"}`} aria-hidden />
                <p className="mt-2 font-semibold text-white">{title}</p>
                <p className="text-xs text-slate-400">{body}</p>
              </button>
            ))}
          </div>
          {s.mode === "live" && s.caps && (() => {
            const st = describeLiveStatus(s.caps);
            if (st.level === "none") return <div className="mt-4"><ErrorState message={`${st.title}. ${st.body} See the going-live checklist in Docs.`} /></div>;
            if (st.level === "partial") return <p className="mt-4 rounded-lg border border-sky/30 bg-sky/[0.07] p-3 text-sm text-sky-100" role="status"><strong>{st.title}.</strong> {st.body}</p>;
            return null;
          })()}
        </Card>

        <Card>
          <h2 className="mb-1 text-lg font-semibold text-white">GitHub account</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) s.setUsername(draft);
            }}
            className="space-y-3"
          >
            <Field label="GitHub username" htmlFor="settings-user" hint={s.mode === "demo" ? "Demo mode falls back to the sample account octo-demo when empty." : "Required in Live mode. Public data only."}>
              <input id="settings-user" className="input" value={draft} onChange={(e) => setDraft(e.target.value)} autoComplete="off" spellCheck={false} maxLength={40} aria-invalid={!valid} aria-describedby={!valid ? "user-err" : undefined} placeholder="your-github-login" />
            </Field>
            {!valid && <p id="user-err" role="alert" className="text-sm text-rose-300">Not a valid GitHub login (letters, digits and single hyphens, max 39).</p>}
            <button type="submit" className="btn-primary" disabled={!valid || draft === s.username}>Save username</button>
          </form>
        </Card>

        <Card>
          <h2 className="mb-1 text-lg font-semibold text-white">Privacy</h2>
          <div className="divide-y divide-white/10">
            <Toggle id="t-reveal" checked={s.revealInputs} onChange={s.setRevealInputs} label="Reveal raw inputs on my public passport" description="Off by default. When off, the public passport shows scores and tiers but not commit, star or repo counts. Applies to passports issued after you change it." />
            <Toggle id="t-remember" checked={s.rememberUsername} onChange={s.setRememberUsername} label="Remember my GitHub username in this browser" description="Stored in localStorage. Turn off to forget it on reload." />
          </div>
        </Card>

        <Card>
          <h2 className="mb-1 text-lg font-semibold text-white">Data on this device</h2>
          <p className="text-sm text-slate-400">DevPass stores only: mode, username (optional), privacy toggles and record IDs of your current flow. No tokens, keys or attestations are stored in the browser.</p>
          <button
            type="button"
            className="btn-ghost mt-4"
            onClick={() => {
              Object.keys(localStorage).filter((k) => k.startsWith("devpass.")).forEach((k) => localStorage.removeItem(k));
              location.reload();
            }}
          >
            Clear local data
          </button>
        </Card>

        <Card className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">Capability status ({s.mode})</h2>
            <button type="button" className="btn-ghost" onClick={s.reloadCaps}>Refresh</button>
          </div>
          <CapabilityPanel />
          <h3 className="mb-3 mt-6 text-base font-semibold text-white">Primus configuration</h3>
          <ConfigStatusPanel />
          <RuntimeCheck />
          <p className="mt-4 text-xs text-slate-500">Flags are derived from server configuration. Only environment variable names, booleans and a masked public app id are exposed, never secret values.</p>
        </Card>
      </div>
    </>
  );
}
