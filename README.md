# SpendProof × Terminal 3 — the spend gate your agent can't sweet-talk

Built for the **Terminal 3 Build+Scale Agent Micro Grant** (DoraHacks, closes
24 Dec 2026 15:59 UTC).

**Try it:** https://bearbaba.github.io/terminal3-spendproof/ — attack deep links:
[split-payment drain](https://bearbaba.github.io/terminal3-spendproof/?attack=split) ·
[swapped invoice](https://bearbaba.github.io/terminal3-spendproof/?attack=swap) ·
[unknown recipient](https://bearbaba.github.io/terminal3-spendproof/?attack=stranger).
The hosted page is labelled static-demo (browser engine, demo policy, no TEE,
clicks are not traction); run `npm start` for local-mirror / t3-live modes. Existing product, new T3-native core: SpendProof is a
pre-payment verification gate for AI agents that can spend money.

## The idea in one paragraph

Every other spend control shows the agent the rules — so a prompt-injected or
merely clever agent probes the cap, splits payments under the threshold, or
swaps the invoice after approval. SpendProof on Terminal 3 seals the owner's
policy (period budget, per-transaction cap, recipient allowlist, approval
threshold, minimum distinct evidence) inside a **T3N TEE contract**. The agent
submits a spend intent + evidence hashes and gets back exactly one word —
**ALLOW / REVIEW / BLOCK** — plus coarse reason codes and a hash-chained
receipt. It never sees the budget or the allowlist, so there is nothing to
probe. The gate never executes a payment (`paymentExecuted=false` on every
receipt); settlement stays with the owner's existing rail (SpendProof has a
real x402 settlement on Base from its earlier OpenServ build).

## What the gate checks

| Check | Failure |
|---|---|
| Integer cents only (no float money) | `INVALID_AMOUNT` → BLOCK |
| Recipient on sealed allowlist | `RECIPIENT_NOT_ALLOWLISTED` → BLOCK |
| Per-tx cap / period budget | `OVER_BUDGET` → BLOCK |
| Cumulative split-payment drain | `CUMULATIVE_OVER_BUDGET` → REVIEW |
| Distinct evidence count (duplicates don't count) | `INSUFFICIENT_EVIDENCE` → REVIEW |
| Same evidence ID, swapped hash | `CONFLICTING_EVIDENCE_ID` → BLOCK |
| Owner approval at/above threshold | `OWNER_APPROVAL_MISSING` → REVIEW |
| Nonce replay | `REPLAYED_NONCE` → BLOCK |
| Revoked agent / expired policy | BLOCK |

Receipts are SHA-256 over canonical JSON and hash-chained per agent, so the
audit trail is reproducible and tamper-evident.

## Architecture

```
Owner ──store-policy (self call)──▶ T3N TEE contract z:<tid>:spendproof
Agent ──review (delegated, billed to agent)──▶  sealed policy + ledger in
                                                private KV map, keyed by
                                                calling_user_did()
                                     ◀── ALLOW/REVIEW/BLOCK + receipt
Public demo ──POST /api/review──▶ src/server.mjs ──▶ t3-live invoke()
                                                  └─▶ local-mirror engine
GET /api/analytics ──▶ traction dashboard (hashed DIDs, demo clicks separate)
```

- `src/policy.mjs` — pure policy engine + ledger (the executable spec).
- `t3-contract/` — Rust TEE contract mirroring the same rules
  (`logic.rs` ≡ `policy.mjs`), `tenant-base` world: **no HTTP import**, so
  the sealed policy cannot leave the enclave. Compiled to WASM (see Honest status);
  register steps in `docs/SETUP-T3.md`.
- `src/t3-client.mjs` — `@terminal3/t3n-sdk` (v5.48.0) integration:
  `T3nClient` + `resolveTrustAnchor` auth, `invoke()` for agent reviews.
- `src/server.mjs` + `public/index.html` — zero-dependency public demo and
  traction dashboard. Mode is always labelled: `t3-live` (TEE, consumes
  credits) vs `local-mirror` (identical engine, no credits, no traction claim).
- `src/analytics.mjs` — grant traction accounting with honesty rules baked
  in: DIDs SHA-256 hashed, demo clicks never counted as users, local vs live
  runs reported separately.

## Run it

```bash
npm install          # @terminal3/t3n-sdk
npm test             # 18 tests, node:test, no network
npm run demo         # 8 deterministic scenarios (the video script)
npm start            # http://localhost:4173 demo + /api/analytics
```

Go live on T3N: follow `docs/SETUP-T3.md` (claim key → org → agent → build
WASM → register → grant `review` → set env). No real money: testnet credits
are covered by Terminal 3 during the grant.

## Honest status

- ✅ Policy engine, ledger, demo server, analytics: working, 18/18 tests.
- ✅ T3 SDK installed and API-verified against installed v5.48.0 exports.
- ✅ TEE contract **compiled**: `cargo test` 10/10 Rust logic tests;
  `cargo build --release --target wasm32-wasip2` →
  `spendproof_t3.wasm` 212,026 bytes, sha256
  `162285ef3234e9bb94e255c70a025cd7b56bbf54cb148150310c1696198206c9`
  (2026-12-16, wit/deps vendored from agent-vault-starter, Apache-2.0).
- ⏳ TEE contract **not yet registered**: needs a claimed T3 key + org/agent
  (docs/SETUP-T3.md steps 1–6). Until then no T3 credits are consumed and
  no traction is claimed.
- ⏳ Traction: zero real users yet. The 8-day plan is in
  `docs/TRACTION-PLAN-8DAY.md`; nothing here fabricates usage.

## Disclosure

SpendProof is the author's existing product (OpenServ two-graph build, real
0.01 USDC x402 settlement on Base, 2026-11-04). This repo is a new,
self-contained Terminal 3 implementation written for this grant. AI-assisted
building, human-directed; all tests and demo runs are real and reproducible
from this repo.
