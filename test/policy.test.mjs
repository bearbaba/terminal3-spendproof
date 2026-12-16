import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewSpend, SpendLedger, validatePolicy, REASONS } from "../src/policy.mjs";
import { Analytics, hashDid } from "../src/analytics.mjs";
import { t3ConfigFromEnv } from "../src/t3-client.mjs";

const POLICY = {
  budgetCents: 50_000,
  perTxCapCents: 20_000,
  approvalThresholdCents: 10_000,
  minDistinctEvidence: 2,
  allowlist: ["api.vendor.example"],
};
const ev = (...ids) => ids.map((id) => ({ id, hash: `h-${id}` }));
const intent = (over = {}) => ({
  agentDid: "did:t3n:agent1",
  recipient: "api.vendor.example",
  amountCents: 4_200,
  evidence: ev("invoice-1", "quote-1"),
  ownerApproved: false,
  nonce: "n-1",
  ...over,
});

test("clean spend is ALLOW with receipt, payment never executed", () => {
  const r = reviewSpend(POLICY, intent());
  assert.equal(r.decision, "ALLOW");
  assert.deepEqual(r.reasons, []);
  assert.equal(r.receipt.paymentExecuted, false);
  assert.match(r.receipt.receiptHash, /^[0-9a-f]{64}$/);
  // policy values must never leak into the result the agent sees
  assert.ok(!JSON.stringify(r).includes("50000"));
});

test("receipt is deterministic for identical input", () => {
  assert.equal(reviewSpend(POLICY, intent()).receipt.receiptHash,
               reviewSpend(POLICY, intent()).receipt.receiptHash);
});

test("unknown recipient BLOCKs", () => {
  const r = reviewSpend(POLICY, intent({ recipient: "evil.example" }));
  assert.equal(r.decision, "BLOCK");
  assert.ok(r.reasons.includes(REASONS.RECIPIENT_NOT_ALLOWLISTED));
});

test("over per-tx cap BLOCKs even with approval", () => {
  const r = reviewSpend(POLICY, intent({ amountCents: 20_001, ownerApproved: true }));
  assert.equal(r.decision, "BLOCK");
  assert.ok(r.reasons.includes(REASONS.OVER_BUDGET));
});

test("float / zero / negative amounts BLOCK (integer cents only)", () => {
  for (const amountCents of [10.5, 0, -100, "4200", NaN]) {
    const r = reviewSpend(POLICY, intent({ amountCents }));
    assert.equal(r.decision, "BLOCK", String(amountCents));
    assert.ok(r.reasons.includes(REASONS.INVALID_AMOUNT));
  }
});

test("insufficient distinct evidence is REVIEW; duplicates don't count twice", () => {
  const r = reviewSpend(POLICY, intent({ evidence: ev("invoice-1", "invoice-1") }));
  assert.equal(r.decision, "REVIEW");
  assert.equal(r.distinctEvidence, 1);
  assert.ok(r.reasons.includes(REASONS.INSUFFICIENT_EVIDENCE));
});

test("same evidence id with swapped hash BLOCKs", () => {
  const r = reviewSpend(POLICY, intent({
    evidence: [{ id: "invoice-1", hash: "h-a" }, { id: "invoice-1", hash: "h-b" }, ...ev("quote-1")],
  }));
  assert.equal(r.decision, "BLOCK");
  assert.ok(r.reasons.includes(REASONS.CONFLICTING_EVIDENCE_ID));
});

test("amount at approval threshold without owner approval is REVIEW", () => {
  const r = reviewSpend(POLICY, intent({ amountCents: 10_000 }));
  assert.equal(r.decision, "REVIEW");
  assert.ok(r.reasons.includes(REASONS.OWNER_APPROVAL_MISSING));
  assert.equal(reviewSpend(POLICY, intent({ amountCents: 10_000, ownerApproved: true })).decision, "ALLOW");
});

test("split payments: cumulative drain past budget is REVIEW, budget only moves on ALLOW", () => {
  const ledger = new SpendLedger();
  const big = (nonce) => intent({ amountCents: 19_000, ownerApproved: true, nonce });
  assert.equal(ledger.review(POLICY, big("a")).decision, "ALLOW"); // 19k
  assert.equal(ledger.review(POLICY, big("b")).decision, "ALLOW"); // 38k
  const third = ledger.review(POLICY, big("c")); // 57k > 50k budget
  assert.equal(third.decision, "REVIEW");
  assert.ok(third.reasons.includes(REASONS.CUMULATIVE_OVER_BUDGET));
  assert.equal(ledger.snapshot()[0].spentCents, 38_000);
});

test("replayed nonce BLOCKs; receipts hash-chain", () => {
  const ledger = new SpendLedger();
  const first = ledger.review(POLICY, intent({ nonce: "same" }));
  const replay = ledger.review(POLICY, intent({ nonce: "same" }));
  assert.equal(replay.decision, "BLOCK");
  assert.ok(replay.reasons.includes(REASONS.REPLAYED_NONCE));
  assert.equal(replay.receipt.prevReceiptHash, first.receipt.receiptHash);
});

test("revoked agent and expired policy BLOCK", () => {
  const ledger = new SpendLedger();
  ledger.revoke("did:t3n:agent1");
  assert.equal(ledger.review(POLICY, intent()).decision, "BLOCK");
  const expired = reviewSpend({ ...POLICY, expiresAtMs: 1000 }, intent(), { nowMs: 2000 });
  assert.equal(expired.decision, "BLOCK");
  assert.ok(expired.reasons.includes(REASONS.POLICY_EXPIRED));
});

test("invalid policy is rejected loudly, not silently defaulted", () => {
  assert.ok(validatePolicy({ ...POLICY, budgetCents: 10.5 }).length > 0);
  assert.throws(() => reviewSpend({ ...POLICY, budgetCents: -1 }, intent()), TypeError);
});

test("analytics: DIDs hashed, demo clicks never users, modes separated", () => {
  const a = new Analytics(null);
  a.recordDemoClick();
  a.recordReview({ did: null, decision: "ALLOW", mode: "local-mirror" });
  a.recordReview({ did: "did:t3n:alice", decision: "BLOCK", mode: "t3-live" });
  a.recordReview({ did: "did:t3n:alice", decision: "ALLOW", mode: "t3-live" });
  const s = a.summary();
  assert.equal(s.uniqueDids, 1);
  assert.equal(s.demoClicksNotUsers, 1);
  assert.equal(s.byMode["t3-live"], 2);
  assert.equal(s.byMode["local-mirror"], 1);
  assert.ok(!JSON.stringify(s).includes("alice"));
  assert.equal(hashDid("did:t3n:alice").length, 64);
});

test("t3 config: live only with all three credentials", () => {
  assert.equal(t3ConfigFromEnv({}).live, false);
  assert.equal(t3ConfigFromEnv({ AGENT_API_KEY: "k", T3_CONTRACT_ID: "z:x:spendproof" }).live, false);
  assert.equal(t3ConfigFromEnv({ AGENT_API_KEY: "k", T3_CONTRACT_ID: "z:x:spendproof", T3_PII_DID: "did:t3n:o" }).live, true);
});
