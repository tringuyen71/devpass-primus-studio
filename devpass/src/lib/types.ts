/**
 * Core domain types for DevPass. Every record carries a `mode` so Demo and Live
 * data can never be confused.
 */

export type AppMode = "demo" | "live";

export type StepState = "idle" | "pending" | "success" | "failed" | "unavailable";

/* ---------------------------------------------------------------- GitHub */

export interface GitHubProfile {
  username: string;
  /** Numeric GitHub account id. Used for subject binding. null when unknown. */
  githubId: number | null;
  createdAt: string | null;
  fetchedAt: string;
  /** "demo-seed" is deterministic sample data. Never shown as real. */
  source: "demo-seed" | "github-api";
  publicRepos: number | null;
  followers: number | null;
  /** Sum over owned, non-fork public repos. */
  totalStars: number | null;
  totalForks: number | null;
  contributions: {
    commits: number | null;
    pullRequests: number | null;
    issues: number | null;
  };
  oss: {
    /** Distinct public repos owned by others where the user had a PR merged. */
    externalReposContributed: number | null;
  };
  /** Count of owned public repos per primary language. null when unknown. */
  languages: { name: string; repos: number }[] | null;
  activity: {
    /** Contributions per calendar month, oldest first, last 12 months. */
    monthly: number[] | null;
    lastActiveAt: string | null;
  };
  /** Human readable notes about data that could not be fetched. */
  notes: string[];
}

/* --------------------------------------------------------------- Scoring */

export type TierId = "explorer" | "builder" | "contributor" | "advanced" | "expert" | "elite";

export interface Tier {
  id: TierId;
  label: string;
  min: number;
  max: number;
}

export interface ScoreComponent {
  id: string;
  label: string;
  score: number;
  max: number;
  /** The raw input after normalisation, or null when missing. */
  input: number | null;
  inputLabel: string;
  formula: string;
  insufficient: boolean;
  note?: string;
}

export interface ScoreCategory {
  id: "longevity" | "activity" | "openSource" | "language" | "consistency";
  label: string;
  score: number;
  max: number;
  components: ScoreComponent[];
}

export interface ScoreBreakdown {
  total: number;
  max: 1000;
  tier: Tier;
  categories: ScoreCategory[];
  /** Messages for every input that was missing and counted as 0. */
  insufficientData: string[];
  computedAt: string;
}

/* ----------------------------------------------------------- Credentials */

export type CredentialStatus = "locked" | "eligible" | "attested" | "verified" | "expired";

export type CredentialId =
  | "account_age"
  | "contribution"
  | "active_developer"
  | "language_specialist"
  | "oss_contributor"
  | "reputation_threshold";

export interface CredentialLevel {
  level: 1 | 2 | 3;
  label: string;
  threshold: number;
}

export interface CredentialDefinition {
  id: CredentialId;
  name: string;
  description: string;
  rule: string;
  unit: string;
  evidenceSource: string;
  levels: [CredentialLevel, CredentialLevel, CredentialLevel];
}

export interface CredentialEligibility {
  id: CredentialId;
  /** Measured metric, or null when data is missing. */
  value: number | null;
  /** 0 = not eligible. */
  achievedLevel: 0 | 1 | 2 | 3;
  nextThreshold: number | null;
  insufficientData: boolean;
  note?: string;
}

export interface Credential {
  id: CredentialId;
  name: string;
  status: CredentialStatus;
  level: 0 | 1 | 2 | 3;
  levelLabel: string | null;
  value: number | null;
  /** True when the status comes from a Demo-mode simulation. */
  simulated: boolean;
  expiresAt: string | null;
  note?: string;
}

/* ------------------------------------------------- Attestation / Proof */

export type RecordStatus =
  | "pending"
  | "received"
  | "verified"
  | "rejected"
  | "expired"
  | "failed";

export interface Challenge {
  id: string;
  mode: AppMode;
  username: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
  usedAt: string | null;
}

/** Shape of an attestation as produced by the Primus zktls-js-sdk. */
export interface PrimusAttestation {
  recipient: string;
  request: { url: string; header: string; method: string; body: string };
  reponseResolve: { keyName: string; parseType: string; parsePath: string }[];
  data: string;
  attConditions: string;
  timestamp: number;
  additionParams: string;
  attestors: { attestorAddr: string; url: string }[];
  signatures: string[];
}

/** Timing facts about one backend attestation run. No secrets, no payloads. */
export interface AttestationDiagnostics {
  /** true when the WASM runtime had to be initialised in this request (cold instance). */
  coldStart: boolean;
  phases: { name: string; ms: number }[];
  totalMs: number;
  /** Phase that failed or timed out, when the run did not succeed. */
  failedPhase: string | null;
  instanceUptimeSec: number;
  node: string;
  /** What was attested: host/path/method and parse paths only. No headers, secrets or signatures. */
  request?: AttestationRequestSummary;
  /** Sanitised detail of the last SDK error, when the run failed. */
  sdkError?: SdkErrorDetail | null;
  /** One entry per attempt (the run retries once on transient network errors). */
  attempts?: { attempt: number; algorithm: string; code: string; retcode: string | null; ms: number }[];
  /** Configured PRIMUS_ATTESTATION_MODE. */
  configuredMode?: AttestationMode;
  /** WebSocket/HTTPS reachability of the Primus network from this host, taken after a connection failure. */
  network?: NetworkProbe | null;
}

export type AttestationMode = "auto" | "proxytls" | "mpctls";

/** Result of opening WebSocket (wss) and HTTPS connections from this server to the Primus network. */
export interface NetworkProbe {
  checkedAt: string;
  results: { name: string; host: string; scheme: "wss" | "https"; ok: boolean; ms: number; status?: number; error?: string; skipped?: string }[];
}

export interface AttestationRequestSummary {
  method: string;
  host: string;
  path: string;
  headerNames: string[];
  parsePaths: string[];
  algorithm: string;
  resultType: string;
  additionParamsBytes: number;
}

export interface SdkErrorDetail {
  name: string;
  code: string;
  subCode: string | null;
  /** true when the SDK has no text for this code and showed its generic "Undefined error" message. */
  messageIsGeneric: boolean;
  retcode: string | null;
  retdesc: string | null;
  errlog: { code: string | null; type: string | null; desc: string | null } | null;
  stages: { stage: string; status: string | null; statusDescription: string | null; errCode: string | null }[];
}

export type AttestationMethod = "backend" | "extension" | "simulated";

export interface Attestation {
  id: string;
  mode: AppMode;
  simulated: boolean;
  /** How the zkTLS session is run: server (core SDK), browser extension, or Demo simulation. */
  method: AttestationMethod;
  status: RecordStatus;
  subject: { username: string; githubId: number | null };
  challengeId: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
  /** When the zkTLS session happened (from the attestation timestamp). */
  attestedAt: string | null;
  /** sha256 of the canonical attestation payload. */
  dataHash: string | null;
  signatureHash: string | null;
  attestorAddress: string | null;
  /** Fields extracted from attestation `data`, never client supplied scores. */
  attestedFields: Record<string, string | number> | null;
  verifiedAt: string | null;
  failureReason: string | null;
  /** Backend runs only: phase timings for troubleshooting. */
  diagnostics?: AttestationDiagnostics | null;
  /** Server-fetched GitHub snapshot used for scoring. */
  profile: GitHubProfile | null;
  createdAt: string;
}

export interface DvcJob {
  id: string;
  mode: AppMode;
  simulated: boolean;
  /** Remote DVC task id (Live) or sim id (Demo). */
  taskId: string;
  programId: string;
  status: "queued" | "running" | "done" | "error" | "paused" | "simulated";
  submittedAt: string;
  updatedAt: string;
  error: string | null;
}

export interface ProofPublicOutputs {
  subject: string;
  githubId: number | null;
  score: number;
  tier: TierId;
  credentials: { id: CredentialId; level: number }[];
  attestationHash: string;
  nonce: string;
}

export interface Proof {
  id: string;
  mode: AppMode;
  simulated: boolean;
  status: RecordStatus;
  attestationId: string;
  subject: { username: string; githubId: number | null };
  dvcJob: DvcJob;
  proofHash: string | null;
  publicOutputs: ProofPublicOutputs | null;
  verifiedAt: string | null;
  failureReason: string | null;
  createdAt: string;
  expiresAt: string;
}

/* -------------------------------------------------------------- Passport */

export interface Passport {
  id: string;
  mode: AppMode;
  simulated: boolean;
  subject: { username: string; githubId: number | null };
  holder: string;
  score: number;
  tier: Tier;
  breakdown: ScoreBreakdown;
  credentials: Credential[];
  attestationId: string;
  proofId: string;
  issuedAt: string;
  expiresAt: string;
  revokedAt: string | null;
  /** Whether raw component inputs and credential values are shown publicly. */
  disclosure: { revealInputs: boolean };
  /** sha256 digest over the canonical passport body. A digest, not a signature. */
  integrityHash: string;
}

/* ---------------------------------------------------------- Verification */

export type VerifyOutcome =
  | "valid"
  | "valid_simulated"
  | "invalid"
  | "expired"
  | "stale"
  | "not_found"
  | "unverifiable";

export interface VerificationCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface VerificationResult {
  id: string;
  kind: "passport" | "proof" | "attestation" | "unknown";
  outcome: VerifyOutcome;
  mode: AppMode | null;
  simulated: boolean;
  checks: VerificationCheck[];
  subject: { username: string; githubId: number | null } | null;
  freshness: {
    issuedAt: string;
    expiresAt: string;
    ageSeconds: number;
    maxAgeSeconds: number;
    stale: boolean;
    expired: boolean;
  } | null;
  summary: string;
  checkedAt: string;
}

/* ------------------------------------------------------------ Capability */

export type CapabilityKey =
  | "github"
  | "zktlsAttestation"
  | "attestationVerification"
  | "dvc"
  | "zkvmProof"
  | "proofVerification"
  | "passportIssuance"
  | "onchain";

export interface Capability {
  available: boolean;
  /** Why it is unavailable, or a caveat when available. */
  reason: string;
  /** Names of missing env vars that would enable it. */
  missingEnv: string[];
}

export type CapabilityFlags = Record<CapabilityKey, Capability>;

/** Configuration facts safe to show in the UI: booleans and a masked public id. */
export interface ConfigStatus {
  primus: {
    appId: { configured: boolean; masked: string | null; source: "env" | "default" | null };
    appSecretPresent: boolean;
    templatePresent: boolean;
    /** Backend = zktls-core-sdk on the server (primary). Extension = browser SDK + template (optional). */
    paths: {
      backend: { ready: boolean; missingEnv: string[] };
      extension: { ready: boolean; missingEnv: string[] };
    };
    attestor: { address: string; isDefault: boolean };
  };
  dvc: { endpointPresent: boolean; programIdPresent: boolean; configured: boolean };
  verifier: { endpointPresent: boolean };
  github: { tokenPresent: boolean };
  /** How Live attestation is executed on this host. */
  runtime: { attestationExecution: "background" | "inline"; inlineBudgetSeconds: number; attestationMode: AttestationMode };
}

export interface CapabilitiesResponse {
  /** The mode these `active` flags describe (query `?mode=` or the server default). */
  mode: AppMode;
  active: CapabilityFlags;
  /** Demo mode capabilities are always simulated and never verified. */
  demo: CapabilityFlags;
  live: CapabilityFlags;
  /** True only when every Live capability up to passport issuance is configured. */
  liveConfigured: boolean;
  /** True when Live attestation can run on the backend path (app id + secret present). */
  liveAttestationReady: boolean;
  defaultMode: AppMode;
  config: ConfigStatus;
}

/* ------------------------------------------------------------- Audit log */

export interface AuditEntry {
  id: string;
  at: string;
  mode: AppMode;
  action: string;
  ok: boolean;
  targetId: string | null;
  detail: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string };
}
