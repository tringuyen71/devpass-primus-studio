import type { CapabilitiesResponse } from "./types";

export interface LiveStatus {
  /** none: attestation cannot run. partial: attestation works, proofs and passports do not. full: everything. */
  level: "unknown" | "none" | "partial" | "full";
  title: string;
  body: string;
  missing: string[];
}

/** One honest description of Live readiness, shared by the banner and Settings. */
export function describeLiveStatus(caps: CapabilitiesResponse | null): LiveStatus {
  if (!caps) return { level: "unknown", title: "LIVE MODE", body: "Checking server configuration.", missing: [] };
  const live = caps.live;
  if (!caps.liveAttestationReady) {
    const missing = live.zktlsAttestation.missingEnv;
    return {
      level: "none",
      title: "LIVE MODE NOT CONFIGURED",
      body: `Attestation is disabled until the server has ${missing.length ? missing.join(", ") : "its Primus credentials"}. Proofs and passports are disabled too.`,
      missing,
    };
  }
  if (!caps.liveConfigured) {
    const missing = [...new Set([...live.dvc.missingEnv, ...live.zkvmProof.missingEnv, ...live.proofVerification.missingEnv, ...live.passportIssuance.missingEnv])];
    return {
      level: "partial",
      title: "LIVE ATTESTATION READY",
      body: `Real attestations can be requested and verified. DVC, proof verification and passport issuance are not configured${missing.length ? ` (missing: ${missing.join(", ")})` : ""}, so proofs and passports stay disabled.`,
      missing,
    };
  }
  return { level: "full", title: "LIVE MODE", body: "Real integrations only. Nothing is simulated.", missing: [] };
}
