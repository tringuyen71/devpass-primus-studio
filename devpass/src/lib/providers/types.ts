/**
 * Provider abstraction. DemoProvider simulates everything and labels it.
 * LivePrimusProvider performs real calls only when configured, and otherwise
 * throws CapabilityUnavailableError. It never falls back to fake success.
 */
import type { AppMode, AttestationDiagnostics, Challenge, GitHubProfile, PrimusAttestation } from "../types";

export interface AttestationRequestResult {
  /** Demo: a pre-built SIMULATED attestation. Live: always null (the user runs the zkTLS session). */
  attestation: PrimusAttestation | null;
  /** Live: JSON string for the zktls-js-sdk `startAttestation(...)`. */
  signedRequest: string | null;
  /** Live: the public Primus application ID the browser SDK must be initialised with. */
  appId: string | null;
  instructions: string;
}

export interface DvcSubmitResult {
  taskId: string;
  status: "queued" | "running" | "done" | "error" | "paused" | "simulated";
}

export interface DvcPollResult {
  status: DvcSubmitResult["status"];
  /** Raw `proof_fixture` string from the DVC task, or null while not ready. */
  proofFixture: string | null;
  resultText: string | null;
  error: string | null;
}

export interface ProofVerifyResult {
  valid: boolean;
  /** Untrusted. The service recomputes and compares before trusting anything. */
  publicOutputs: unknown;
  detail: string;
}

export interface PrimusProvider {
  readonly mode: AppMode;
  getGitHubProfile(username: string, now: Date): Promise<GitHubProfile>;
  /**
   * Demo: simulated attestation. Live: the OPTIONAL browser-extension path
   * (signed request for the browser SDK; needs a template). Not used for the backend path.
   */
  requestAttestation(ctx: {
    challenge: Challenge;
    username: string;
    profile: GitHubProfile;
    now: Date;
  }): Promise<AttestationRequestResult>;
  /**
   * Live PRIMARY path: the server runs the zkTLS session with @primuslabs/zktls-core-sdk
   * for GET https://api.github.com/users/{login}. Resolves the raw attestation.
   * Demo throws: it never runs zkTLS.
   */
  runBackendAttestation(ctx: { challenge: Challenge; username: string; timeoutMs?: number; onDiagnostics?: (d: AttestationDiagnostics) => void }): Promise<PrimusAttestation>;
  submitDvcTask(ctx: { attestation: PrimusAttestation; profile: GitHubProfile; now: Date }): Promise<DvcSubmitResult & { programId: string }>;
  pollDvcTask(ctx: { taskId: string; attestation: PrimusAttestation; profile: GitHubProfile; now: Date }): Promise<DvcPollResult>;
  verifyProof(ctx: { proofFixture: string; programId: string }): Promise<ProofVerifyResult>;
}
