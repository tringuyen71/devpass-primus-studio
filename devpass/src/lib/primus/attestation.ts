/**
 * Primus zkTLS attestation helpers.
 *
 * `encodeAttestation` and `verifySignature` port the verification logic of
 * `primus-labs/zktls-js-sdk` (src/utils.ts encodeAttestation and
 * src/index.ts verifyAttestation): keccak256 over the packed attestation
 * fields, signer recovered from signatures[0] and compared with the Primus
 * attestor address. https://github.com/primus-labs/zktls-js-sdk
 *
 * Everything else here (nonce binding, subject binding, freshness, replay) is
 * DevPass policy layered on top.
 */
import { encodePacked, keccak256, recoverAddress, type Hex } from "viem";
import { canonicalJson, sha256Hex } from "../crypto";
import type { PrimusAttestation, VerificationCheck } from "../types";

export const DEMO_SIM_SALT = "devpass-demo-simulation-v1";

export function encodeRequest(req: PrimusAttestation["request"]): Hex {
  return keccak256(encodePacked(["string", "string", "string", "string"], [req.url, req.header, req.method, req.body]));
}

export function encodeResponse(resolves: PrimusAttestation["reponseResolve"]): Hex {
  let acc: Hex = "0x";
  for (const r of resolves) {
    acc = encodePacked(["bytes", "string", "string", "string"], [acc, r.keyName, r.parseType, r.parsePath]);
  }
  return keccak256(acc);
}

export function encodeAttestation(att: PrimusAttestation): Hex {
  return keccak256(
    encodePacked(
      ["address", "bytes32", "bytes32", "string", "string", "uint64", "string"],
      [
        att.recipient as Hex,
        encodeRequest(att.request),
        encodeResponse(att.reponseResolve),
        att.data,
        att.attConditions,
        BigInt(att.timestamp),
        att.additionParams,
      ],
    ),
  );
}

export async function recoverSigner(att: PrimusAttestation): Promise<string> {
  const sig = att.signatures[0];
  if (!sig) throw new Error("Attestation has no signature.");
  return recoverAddress({ hash: encodeAttestation(att), signature: sig as Hex });
}

/** Address-shaped value binding an attestation to one challenge + account. */
export function expectedRecipient(challengeId: string, username: string): string {
  return `0x${sha256Hex(`devpass-recipient:${challengeId}:${username.toLowerCase()}`).slice(0, 40)}`;
}

/** The additionParams string DevPass puts into the signed request. */
export function buildAdditionParams(nonce: string, challengeId: string): string {
  return JSON.stringify({ devpass: 1, nonce, challengeId });
}

export interface AttestationPolicy {
  mode: "demo" | "live";
  attestorAddress: string;
  now: Date;
  maxAgeMs: number;
  clockSkewMs: number;
  expected: {
    username: string;
    githubId: number | null;
    /** GitHub account creation time from the server-fetched profile, when known. */
    createdAt?: string | null;
    nonce: string;
    challengeId: string;
    /** Signature hashes already accepted (replay guard). */
    usedSignatureHashes: ReadonlySet<string>;
  };
}

export interface AttestationCheckResult {
  ok: boolean;
  checks: VerificationCheck[];
  fields: Record<string, string | number> | null;
  signatureHash: string | null;
  dataHash: string | null;
  signer: string | null;
}

const check = (id: string, label: string, passed: boolean, detail: string): VerificationCheck => ({
  id,
  label,
  passed,
  detail,
});

function parseData(data: string): Record<string, string | number> | null {
  try {
    const v: unknown = JSON.parse(data);
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    const out: Record<string, string | number> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (typeof x === "string" || typeof x === "number") out[k] = x;
    }
    return out;
  } catch {
    return null;
  }
}

export function simulatedSignature(att: Omit<PrimusAttestation, "signatures">): string {
  return `sim_sig_${sha256Hex(`${canonicalJson(att)}|${DEMO_SIM_SALT}`)}`;
}

/**
 * Runs every attestation check and returns each as a labelled result. Never
 * throws for bad input: a malformed attestation yields failed checks.
 */
export async function checkAttestation(att: PrimusAttestation, policy: AttestationPolicy): Promise<AttestationCheckResult> {
  const checks: VerificationCheck[] = [];
  const { expected } = policy;
  let signer: string | null = null;
  let signatureHash: string | null = null;

  // 1. Signature
  const sig = att.signatures?.[0] ?? "";
  signatureHash = sig ? sha256Hex(sig) : null;
  if (policy.mode === "live") {
    try {
      signer = await recoverSigner(att);
      const ok = signer.toLowerCase() === policy.attestorAddress.toLowerCase();
      checks.push(
        check("signature", "Attestor signature", ok, ok ? `Signed by Primus attestor ${signer}.` : `Recovered ${signer}, expected ${policy.attestorAddress}.`),
      );
    } catch (e) {
      checks.push(check("signature", "Attestor signature", false, `Signature could not be recovered: ${(e as Error).message}`));
    }
  } else {
    const { signatures: _drop, ...body } = att;
    void _drop;
    const ok = sig === simulatedSignature(body);
    signer = "SIMULATED";
    checks.push(check("signature", "Simulated signature (Demo)", ok, ok ? "Matches the Demo simulation digest. NOT a real Primus signature." : "Simulation digest mismatch."));
  }

  // 2. Replay: signature never accepted before
  const replayed = signatureHash !== null && expected.usedSignatureHashes.has(signatureHash);
  checks.push(check("replay", "Signature not reused", !replayed && signatureHash !== null, replayed ? "This attestation signature was already accepted." : "First use of this signature."));

  // 3. Freshness
  const ts = Number(att.timestamp);
  const age = policy.now.getTime() - ts;
  const fresh = Number.isFinite(ts) && age <= policy.maxAgeMs && age >= -policy.clockSkewMs;
  checks.push(
    check("freshness", "Attestation freshness", fresh, fresh ? `Attested ${Math.max(0, Math.round(age / 1000))}s ago.` : `Attestation timestamp is outside the allowed window (max age ${Math.round(policy.maxAgeMs / 3600000)}h).`),
  );

  // 4. Nonce binding
  let nonceOk = false;
  try {
    const p = JSON.parse(att.additionParams) as { nonce?: unknown; challengeId?: unknown };
    nonceOk = p.nonce === expected.nonce && p.challengeId === expected.challengeId;
  } catch {
    nonceOk = false;
  }
  checks.push(check("nonce", "Challenge nonce bound", nonceOk, nonceOk ? "Signed request carries the issued nonce." : "Nonce or challenge in the signed request does not match."));

  // 5. Recipient binding
  const wantRecipient = expectedRecipient(expected.challengeId, expected.username);
  const recipientOk = typeof att.recipient === "string" && att.recipient.toLowerCase() === wantRecipient.toLowerCase();
  checks.push(check("recipient", "Recipient binding", recipientOk, recipientOk ? "Recipient matches this challenge and account." : "Recipient does not match this challenge and account."));

  // 6. Source URL binding: the public user endpoint, or the authenticated /user endpoint.
  //    Either way the attested login + id (check 7) bind the data to the account.
  const urlNorm = typeof att.request?.url === "string" ? att.request.url.toLowerCase().split("?")[0].replace(/\/$/, "") : "";
  const allowedUrls = [`https://api.github.com/users/${expected.username}`.toLowerCase(), "https://api.github.com/user"];
  const urlOk = allowedUrls.includes(urlNorm);
  checks.push(check("source", "Data source", urlOk, urlOk ? "Attested request is a GitHub user endpoint." : `Attested request URL must be ${allowedUrls.join(" or ")}.`));

  // 7. Subject binding from attested data
  const fields = parseData(att.data);
  const login = fields?.login;
  const loginOk = typeof login === "string" && login.toLowerCase() === expected.username.toLowerCase();
  checks.push(check("subject_login", "Subject login", loginOk, loginOk ? "Attested login matches the account." : "Attested login is missing or differs from the account."));
  if (expected.githubId !== null) {
    const idOk = fields !== null && Number(fields.id) === expected.githubId;
    checks.push(check("subject_id", "Subject GitHub id", idOk, idOk ? "Attested numeric id matches GitHub." : "Attested numeric id is missing or differs from GitHub."));
  }

  if (fields && fields.created_at !== undefined && expected.createdAt) {
    const same = Date.parse(String(fields.created_at)) === Date.parse(expected.createdAt);
    checks.push(check("subject_created", "Account creation time", same, same ? "Attested created_at matches GitHub." : "Attested created_at differs from GitHub, so this is likely a different account."));
  }

  return {
    ok: checks.every((c) => c.passed),
    checks,
    fields,
    signatureHash,
    dataHash: sha256Hex(canonicalJson(att)),
    signer,
  };
}
