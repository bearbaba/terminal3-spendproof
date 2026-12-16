//! SpendProof TEE contract entry point (Terminal 3 / T3N).
//!
//! Pattern follows the official walkthrough (docs.terminal3.io
//! walkthrough/write-contract): functions export through the `contracts`
//! WIT interface, data is keyed by calling_user_did() — never by a DID from
//! the input — and responses carry decisions/reason codes only, never policy
//! values. STATUS: compiles to a wasm32-wasip2 component against vendored
//! wit/deps (host:interfaces@2.4.0, host:tenant@2.0.0 from
//! agent-vault-starter); registration pending a claimed T3 key — see
//! docs/SETUP-T3.md.

pub mod logic;

#[cfg(target_arch = "wasm32")]
mod component {
    use super::logic::{review, Intent, LedgerState, Policy};
    use serde_json::{json, Value};

    wit_bindgen::generate!({
        world: "spendproof",
        path: "wit",
        generate_all,
    });

    use exports::z::spendproof::contracts::{GenericInput, Guest};
    use host::interfaces::{kv_store, logging};
    use host::tenant::tenant_context;

    fn map_name() -> String {
        format!("z:{}:spendproof", hex::encode(tenant_context::tenant_did()))
    }

    fn input(req: &GenericInput) -> Result<Value, String> {
        let bytes = req.input.as_deref().ok_or("missing input")?;
        serde_json::from_slice(bytes).map_err(|_| "invalid JSON input".to_string())
    }

    fn reply(value: Value) -> Result<Vec<u8>, String> {
        serde_json::to_vec(&value).map_err(|e| e.to_string())
    }

    fn subject_key() -> Result<String, String> {
        // The owner whose policy this call touches. On an agent's delegated
        // call this is the owner who granted it — the agent cannot name
        // anyone else.
        let did = tenant_context::calling_user_did().ok_or("no calling user")?;
        Ok(hex::encode(did))
    }

    struct Component;

    impl Guest for Component {
        fn store_policy(req: GenericInput) -> Result<Vec<u8>, String> {
            if tenant_context::is_delegated() {
                return Err("store-policy is owner-only".into());
            }
            let key = subject_key()?;
            let policy: Policy =
                serde_json::from_value(input(&req)?).map_err(|_| "invalid policy".to_string())?;
            if policy.budget_cents <= 0 || policy.min_distinct_evidence < 1 {
                return Err("invalid policy values".into());
            }
            let bytes = serde_json::to_vec(&policy).map_err(|e| e.to_string())?;
            kv_store::put(&map_name(), format!("policy:{key}").as_bytes(), &bytes)?;
            logging::info("store-policy: sealed")?; // never log a value
            reply(json!({ "stored": true, "custom": { "spendproof_op": "store-policy" } }))
        }

        fn review(req: GenericInput) -> Result<Vec<u8>, String> {
            let key = subject_key()?;
            let policy_bytes = kv_store::get(&map_name(), format!("policy:{key}").as_bytes())?
                .ok_or("no sealed policy for caller")?;
            let policy: Policy =
                serde_json::from_slice(&policy_bytes).map_err(|_| "corrupt policy".to_string())?;
            let intent: Intent =
                serde_json::from_value(input(&req)?).map_err(|_| "invalid intent".to_string())?;
            let state: LedgerState = kv_store::get(&map_name(), format!("ledger:{key}").as_bytes())?
                .and_then(|b| serde_json::from_slice(&b).ok())
                .unwrap_or_default();
            let now_ms = (tenant_context::cluster_timestamp_secs() as i64) * 1000;
            let result = review(&policy, &intent, &state, now_ms);

            // Persist ledger: nonce always consumed; budget only on ALLOW.
            let mut next = state.clone();
            if !intent.nonce.is_empty() {
                next.seen_nonces.push(intent.nonce.clone());
            }
            if result.decision == "ALLOW" {
                next.spent_cents += intent.amount_cents;
            }
            let bytes = serde_json::to_vec(&next).map_err(|e| e.to_string())?;
            kv_store::put(&map_name(), format!("ledger:{key}").as_bytes(), &bytes)?;

            reply(json!({
                "decision": result.decision,
                "reasons": result.reasons,
                "distinct_evidence": result.distinct_evidence,
                "payment_executed": false,
                "custom": { "spendproof_op": "review", "decision": result.decision }
            }))
        }

        fn forget(_req: GenericInput) -> Result<Vec<u8>, String> {
            if tenant_context::is_delegated() {
                return Err("forget is owner-only".into());
            }
            let key = subject_key()?;
            let deleted = kv_store::delete(&map_name(), format!("policy:{key}").as_bytes())?;
            reply(json!({ "deleted": deleted, "custom": { "spendproof_op": "forget" } }))
        }
    }

    export!(Component);
}
