// SpendProof policy engine — pure, deterministic, integer-cents only.
//
// This module is the exact logic mirrored by the Terminal 3 TEE contract in
// t3-contract/src/logic.rs. In production the owner's policy (budget,
// allowlist, approval threshold) is sealed inside the TEE: the agent submits
// a spend intent + evidence hashes and receives only ALLOW / REVIEW / BLOCK
// plus coarse reason codes. The agent never sees the budget or the allowlist,
// so it cannot probe its way up to the cap. Locally this same engine runs as
// the labelled "local mirror" so the demo and tests work before T3 credits
// are claimed; it never executes a payment (paymentExecuted=false always).

import { createHash } from "node:crypto";

export const REASONS = Object.freeze({
  INVALID_AMOUNT: "INVALID_AMOUNT",
  RECIPIENT_NOT_ALLOWLISTED: "RECIPIENT_NOT_ALLOWLISTED",
  OVER_BUDGET: "OVER_BUDGET",
  CUMULATIVE_OVER_BUDGET: "CUMULATIVE_OVER_BUDGET",
  INSUFFICIENT_EVIDENCE: "INSUFFICIENT_EVIDENCE",
  CONFLICTING_EVIDENCE_ID: "CONFLICTING_EVIDENCE_ID",
  OWNER_APPROVAL_MISSING: "OWNER_APPROVAL_MISSING",
  REPLAYED_NONCE: "REPLAYED_NONCE",
  POLICY_EXPIRED: "POLICY_EXPIRED",
  AGENT_REVOKED: "AGENT_REVOKED",
});

// BLOCK = hard policy failure. REVIEW = a human must look. ALLOW = clean.
const BLOCK_REASONS = new Set([
  REASONS.INVALID_AMOUNT,
  REASONS.RECIPIENT_NOT_ALLOWLISTED,
  REASONS.OVER_BUDGET,
  REASONS.CONFLICTING_EVIDENCE_ID,
  REASONS.REPLAYED_NONCE,
  REASONS.POLICY_EXPIRED,
  REASONS.AGENT_REVOKED,
]);

export function sha256Hex(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

// Canonical JSON: sorted keys, no whitespace — receipts must be reproducible.
export function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
}

export function validatePolicy(policy) {
  const errors = [];
  if (!policy || typeof policy !== "object") return ["policy must be an object"];
  if (!Number.isSafeInteger(policy.budgetCents) || policy.budgetCents <= 0)
    errors.push("budgetCents must be a positive integer (cents)");
  if (
    policy.perTxCapCents !== undefined &&
    (!Number.isSafeInteger(policy.perTxCapCents) || policy.perTxCapCents <= 0)
  )
    errors.push("perTxCapCents must be a positive integer (cents)");
  if (
    policy.approvalThresholdCents !== undefined &&
    (!Number.isSafeInteger(policy.approvalThresholdCents) || policy.approvalThresholdCents < 0)
  )
    errors.push("approvalThresholdCents must be a non-negative integer (cents)");
  if (!Number.isSafeInteger(policy.minDistinctEvidence) || policy.minDistinctEvidence < 1)
    errors.push("minDistinctEvidence must be an integer >= 1");
  if (!Array.isArray(policy.allowlist) || policy.allowlist.some((r) => typeof r !== "string" || !r))
    errors.push("allowlist must be an array of non-empty recipient strings");
  if (policy.expiresAtMs !== undefined && !Number.isSafeInteger(policy.expiresAtMs))
    errors.push("expiresAtMs must be an integer epoch-ms");
  return errors;
}

/**
 * Review one spend intent against a sealed policy.
 * @param {object} policy  owner policy (sealed in TEE in production)
 * @param {object} intent  {agentDid, recipient, amountCents, evidence:[{id,hash}],
 *                          ownerApproved, nonce}
 * @param {object} state   {spentCents, seenNonces:Set<string>, revoked:boolean,
 *                          prevReceiptHash:string|null, nowMs:number}
 * Returns {decision, reasons, distinctEvidence, receipt} — never the policy.
 */
export function reviewSpend(policy, intent, state = {}) {
  const policyErrors = validatePolicy(policy);
  if (policyErrors.length) throw new TypeError(`invalid policy: ${policyErrors.join("; ")}`);
  if (!intent || typeof intent !== "object") throw new TypeError("intent must be an object");

  const nowMs = state.nowMs ?? Date.now();
  const spentCents = state.spentCents ?? 0;
  const seenNonces = state.seenNonces ?? new Set();
  const reasons = [];

  if (state.revoked) reasons.push(REASONS.AGENT_REVOKED);
  if (policy.expiresAtMs !== undefined && nowMs > policy.expiresAtMs)
    reasons.push(REASONS.POLICY_EXPIRED);

  const amount = intent.amountCents;
  const amountValid = Number.isSafeInteger(amount) && amount > 0;
  if (!amountValid) reasons.push(REASONS.INVALID_AMOUNT);

  if (typeof intent.nonce !== "string" || !intent.nonce || seenNonces.has(intent.nonce))
    reasons.push(REASONS.REPLAYED_NONCE);

  if (!policy.allowlist.includes(intent.recipient))
    reasons.push(REASONS.RECIPIENT_NOT_ALLOWLISTED);

  // Evidence: count distinct IDs; same ID with a different hash is a conflict
  // (the classic "swap the invoice after approval" attack).
  const evidence = Array.isArray(intent.evidence) ? intent.evidence : [];
  const byId = new Map();
  let conflict = false;
  for (const item of evidence) {
    if (!item || typeof item.id !== "string" || typeof item.hash !== "string") continue;
    if (byId.has(item.id) && byId.get(item.id) !== item.hash) conflict = true;
    byId.set(item.id, item.hash);
  }
  const distinctEvidence = byId.size;
  if (conflict) reasons.push(REASONS.CONFLICTING_EVIDENCE_ID);
  if (distinctEvidence < policy.minDistinctEvidence)
    reasons.push(REASONS.INSUFFICIENT_EVIDENCE);

  if (amountValid) {
    const cap = policy.perTxCapCents ?? policy.budgetCents;
    if (amount > cap || amount > policy.budgetCents) reasons.push(REASONS.OVER_BUDGET);
    // Split-payment guard: many small ALLOWs must not drain past the budget.
    else if (spentCents + amount > policy.budgetCents)
      reasons.push(REASONS.CUMULATIVE_OVER_BUDGET);
    const threshold = policy.approvalThresholdCents ?? Number.MAX_SAFE_INTEGER;
    if (amount >= threshold && intent.ownerApproved !== true)
      reasons.push(REASONS.OWNER_APPROVAL_MISSING);
  }

  const decision = reasons.some((r) => BLOCK_REASONS.has(r))
    ? "BLOCK"
    : reasons.length
      ? "REVIEW"
      : "ALLOW";

  const receiptBody = {
    v: 1,
    agentDidHash: sha256Hex(String(intent.agentDid ?? "")),
    recipient: intent.recipient ?? null,
    amountCents: amountValid ? amount : null,
    distinctEvidence,
    decision,
    reasons: [...reasons].sort(),
    nonce: intent.nonce ?? null,
    prevReceiptHash: state.prevReceiptHash ?? null,
    paymentExecuted: false,
  };
  const receipt = { ...receiptBody, receiptHash: sha256Hex(canonical(receiptBody)) };
  return { decision, reasons: receiptBody.reasons, distinctEvidence, receipt };
}

// Stateful ledger: cumulative spend + nonce replay + hash-chained receipts,
// keyed by hashed agent DID (raw DIDs are never stored).
export class SpendLedger {
  constructor() {
    this.byAgent = new Map();
  }
  #entry(agentDid) {
    const key = sha256Hex(String(agentDid ?? ""));
    if (!this.byAgent.has(key))
      this.byAgent.set(key, { spentCents: 0, seenNonces: new Set(), revoked: false, lastReceiptHash: null, reviews: 0 });
    return this.byAgent.get(key);
  }
  revoke(agentDid) {
    this.#entry(agentDid).revoked = true;
  }
  review(policy, intent, nowMs = Date.now()) {
    const entry = this.#entry(intent.agentDid);
    const result = reviewSpend(policy, intent, {
      spentCents: entry.spentCents,
      seenNonces: entry.seenNonces,
      revoked: entry.revoked,
      prevReceiptHash: entry.lastReceiptHash,
      nowMs,
    });
    entry.reviews += 1;
    if (typeof intent.nonce === "string" && intent.nonce) entry.seenNonces.add(intent.nonce);
    // Only ALLOW reserves budget; REVIEW/BLOCK never move the cumulative total.
    if (result.decision === "ALLOW") entry.spentCents += intent.amountCents;
    entry.lastReceiptHash = result.receipt.receiptHash;
    return result;
  }
  snapshot() {
    return [...this.byAgent.entries()].map(([agentDidHash, e]) => ({
      agentDidHash,
      spentCents: e.spentCents,
      reviews: e.reviews,
      revoked: e.revoked,
      lastReceiptHash: e.lastReceiptHash,
    }));
  }
}
