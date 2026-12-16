# DoraHacks BUIDL — nội dung bài nộp (điền khi đã live + có số thật)

> Chỉ điền các ô [LIVE] bằng số/link thật tại thời điểm nộp. Không nộp bản
> còn placeholder. Đọc lại toàn bộ form sau khi lưu.

**Project name:** SpendProof × Terminal 3 — the spend gate your agent can't sweet-talk

**Tagline:** The owner's spend policy is sealed in a Terminal 3 TEE. The agent
gets ALLOW / REVIEW / BLOCK — never the budget, never the allowlist.

**Links**
- Demo (live, t3-live mode): [LIVE URL]
- GitHub repo: [LIVE URL]
- Demo video (≤3 min): [LIVE URL]
- Traction dashboard: [LIVE URL]/api/analytics

**Problem.** AI agents that can spend are governed by rules the agent can
read. A prompt-injected or merely clever agent probes the cap, splits one
purchase into many under-threshold payments, swaps the invoice after
approval, or replays an approved request. Allowance ledgers and trust scores
help, but the policy itself is still visible to the thing it constrains.

**Solution.** SpendProof seals the owner's policy — period budget,
per-transaction cap, recipient allowlist, approval threshold, minimum
distinct evidence — inside a Terminal 3 TEE contract (`z:<tid>:spendproof`,
tenant-base world, no HTTP import: the policy cannot leave the enclave). The
owner grants the agent exactly one function, `review`. Each spend intent is
checked in the enclave: integer-cents amounts, allowlist, caps, cumulative
split-payment drain, distinct-evidence counting, evidence-ID hash conflicts,
owner-approval threshold, nonce replay, revocation/expiry. The agent receives
ALLOW / REVIEW / BLOCK, coarse reason codes, and a hash-chained SHA-256
receipt. The gate never executes payment (`paymentExecuted=false`); owners
keep their existing settlement rail.

**Why Terminal 3.** This product is impossible without confidential compute:
the entire point is that the constrained party cannot see the constraint.
T3N gives us sealed policy storage keyed by `calling_user_did()`, scoped
delegation (agent can call `review`, gets 403 on `store-policy`), per-agent
credit billing, and a tamper-evident activity log we use as traction proof.

**Existing build, honestly.** SpendProof already existed (OpenServ two-graph
gate; real 0.01 USDC x402 settlement on Base, 2026-11-04). This grant build is
a new T3-native implementation: Rust TEE contract mirroring a pure JS policy
engine, 18/18 tests, public demo, traction analytics with hashed DIDs.

**Traction (fill with real numbers on submission day).**
- Unique DIDs that ran reviews: [LIVE]
- T3-live (TEE, credit-consuming) reviews: [LIVE] · credits consumed: [LIVE]
- Decision mix ALLOW/REVIEW/BLOCK: [LIVE]
- Dashboard: [LIVE URL] · T3 activity-log screenshot attached.
- Demo preset clicks are counted separately and are not claimed as users;
  local-mirror runs are reported separately from T3-live runs.

**Visibility.** X launch + technical thread + video post tagging
@terminal3io [LINKS]; Binance Square data posts [LINKS]; dev.to write-up
[LINK]; active in Developer TG @terminal3developer.

**Roadmap.** Agent Directory listing → hosted multi-owner policies →
x402 settlement hook after ALLOW → policy templates for common agent jobs.

**Team.** Solo builder (Pham / bearbaba). AI-assisted building, human
directed; every number above is reproducible from the repo + dashboard.
