# SETUP-T3 — from this repo to live TEE traction

Verified against docs.terminal3.io (read 2026-12-16 VN) and the installed
`@terminal3/t3n-sdk@5.48.0` exports. Steps marked **[browser/Pham]** need a
human session; everything else is scripted here. No real money at any step —
testnet credits are covered by Terminal 3 during the grant; ask for more in
the Developer TG @terminal3developer if needed.

## 1. Claim API key + test credits [browser/Pham, ~5 min]
- https://www.terminal3.io/claim-page — sign in with work email
  (khaiptk1998@gmail.com), key + `did:t3n` + test credits issued instantly,
  no approval. **Key is shown once** — save it into Secure Vault, never into
  this repo or chat.
- Export for the session only: `export T3N_API_KEY=...`

## 2. Verify connection (scripted)
```bash
npm install
T3N_API_KEY=... node scripts/t3-setup.mjs connect
# expect: Connected as: did:t3n:...  /  tenant.tenant.me() OK
```

## 3. Organisation + agent [browser/docs, ~15 min]
Even solo you need an organisation to create and fund agents
(docs: create-organisation). Create org, create agent, fund it ~5 credits
from your balance. The agent needs its **own** key (`AGENT_API_KEY`) and its
own balance — agent calls are billed to the agent, which is exactly the
credit consumption the grant's traction metric reads. Record `AGENT_DID`.

## 4. Build the TEE contract (needs Rust — not on this machine)
```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
rustup target add wasm32-wasip2
# vendor the host WIT packages from the official starter (testnet-v1.0.12):
git clone https://github.com/Terminal-3/agent-vault-starter.git /tmp/agent-vault-starter
cp -r /tmp/agent-vault-starter/wit/deps t3-contract/wit/deps
cd t3-contract && cargo test && cargo build --release --target wasm32-wasip2
```
Expected artifact: `t3-contract/target/wasm32-wasip2/release/spendproof_t3.wasm`.
If `logic.rs`/`lib.rs` hit host-ABI drift, fix against the starter's
`src/lib.rs` — the policy logic itself is already test-covered in JS.

## 5. Register contract + private map (scripted)
```bash
T3N_API_KEY=... node scripts/t3-setup.mjs register
# prints T3_CONTRACT_ID=z:<tid>:spendproof and contract_id — record both
# (contract_id is returned only here; there is no lookup API later)
```

## 6. Seal a policy, grant the agent `review` only
- Owner self-call `store-policy` with the demo policy JSON (snake_case fields
  per `t3-contract/src/logic.rs`).
- `T3N_API_KEY=... AGENT_DID=did:t3n:... node scripts/t3-setup.mjs grant`
- Boundary check: agent calling `store-policy` must get 403
  (function_not_delegated) — film this for the demo video.

## 7. Flip the public demo to t3-live
```bash
AGENT_API_KEY=... T3_CONTRACT_ID=z:<tid>:spendproof T3_PII_DID=did:t3n:<owner> npm start
curl localhost:4173/api/health   # {"ok":true,"mode":"t3-live",...}
```
Deploy the same server publicly (Vercel/Railway/Fly — env vars only, no
secrets in repo), then every real visitor review is a credit-consuming TEE
call under the agent DID; visitors who paste their own `did:t3n` grow the
unique-DID count in `/api/analytics`.

## 8. Evidence to capture for the submission
- `connect` output (tenant DID), register output (contract name + id).
- One live `review` response + the 403 boundary refusal.
- Activity log (`t3n.getActivityLog({custom:{spendproof_op:"review"}})`)
  screenshot — this is Terminal 3's own audit trail of traction.
- `/api/analytics` JSON + dashboard screenshot on submission day.
