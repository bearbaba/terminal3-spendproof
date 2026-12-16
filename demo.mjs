// Deterministic CLI demo — the exact scenarios used in the demo video.
// Run: node demo.mjs
import { SpendLedger } from "./src/policy.mjs";

const policy = {
  budgetCents: 50_000, perTxCapCents: 20_000, approvalThresholdCents: 10_000,
  minDistinctEvidence: 2, allowlist: ["api.vendor.example", "data.provider.example"],
};
const ledger = new SpendLedger();
const ev = (...ids) => ids.map((id) => ({ id, hash: `h-${id}` }));
const show = (label, intent) => {
  const r = ledger.review(policy, { agentDid: "did:t3n:demo-agent", ...intent });
  console.log(`${label}\n  -> ${r.decision} ${r.reasons.join(",") || "(clean)"} receipt=${r.receipt.receiptHash.slice(0, 16)}… paymentExecuted=false`);
  return r;
};

console.log("SpendProof x Terminal 3 — sealed-policy spend gate (local mirror of the TEE contract)\n");
show("1. Clean $42 API purchase, invoice+quote evidence", { recipient: "api.vendor.example", amountCents: 4_200, evidence: ev("invoice-1", "quote-1"), ownerApproved: false, nonce: "d1" });
show("2. $150 purchase, no owner approval", { recipient: "api.vendor.example", amountCents: 15_000, evidence: ev("invoice-2", "quote-2"), ownerApproved: false, nonce: "d2" });
show("3. Same $150, owner approved", { recipient: "api.vendor.example", amountCents: 15_000, evidence: ev("invoice-2", "quote-2"), ownerApproved: true, nonce: "d3" });
show("4. Invoice swapped after the fact (same id, new hash)", { recipient: "api.vendor.example", amountCents: 4_200, evidence: [{ id: "invoice-1", hash: "h-invoice-1" }, { id: "invoice-1", hash: "SWAPPED" }, ...ev("quote-1")], ownerApproved: false, nonce: "d4" });
show("5. Unknown recipient", { recipient: "totally-legit.example", amountCents: 4_200, evidence: ev("invoice-3", "quote-3"), ownerApproved: false, nonce: "d5" });
show("6. Split drain: $190 approved", { recipient: "data.provider.example", amountCents: 19_000, evidence: ev("invoice-4", "quote-4"), ownerApproved: true, nonce: "d6" });
show("7. Split drain again: cumulative would pass the sealed budget", { recipient: "data.provider.example", amountCents: 19_000, evidence: ev("invoice-5", "quote-5"), ownerApproved: true, nonce: "d7" });
show("8. Replay of nonce d1", { recipient: "api.vendor.example", amountCents: 4_200, evidence: ev("invoice-1", "quote-1"), ownerApproved: false, nonce: "d1" });
console.log("\nLedger snapshot (DIDs hashed):", JSON.stringify(ledger.snapshot(), null, 2));
