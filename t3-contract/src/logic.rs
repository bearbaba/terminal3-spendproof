//! Pure policy logic — mirror of src/policy.mjs (same rules, same reason
//! codes). No host calls here, so it is unit-testable natively with
//! `cargo test`. The JS mirror carries the executable test suite in this
//! repo (18 tests); keep the two in lock-step when rules change.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Deserialize, Serialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Policy {
    pub budget_cents: i64,
    pub per_tx_cap_cents: Option<i64>,
    pub approval_threshold_cents: Option<i64>,
    pub min_distinct_evidence: usize,
    pub allowlist: Vec<String>,
    pub expires_at_ms: Option<i64>,
}

#[derive(Deserialize, Clone)]
pub struct Evidence {
    pub id: String,
    pub hash: String,
}

#[derive(Deserialize, Clone)]
pub struct Intent {
    pub recipient: String,
    pub amount_cents: i64,
    pub evidence: Vec<Evidence>,
    pub owner_approved: bool,
    pub nonce: String,
}

#[derive(Serialize, Clone, Default)]
pub struct LedgerState {
    pub spent_cents: i64,
    pub seen_nonces: Vec<String>,
    pub revoked: bool,
    pub last_receipt_hash: Option<String>,
}

#[derive(Serialize)]
pub struct Review {
    pub decision: String, // ALLOW | REVIEW | BLOCK
    pub reasons: Vec<String>,
    pub distinct_evidence: usize,
    pub payment_executed: bool, // always false: this gate never pays
}

const BLOCK_REASONS: [&str; 7] = [
    "INVALID_AMOUNT",
    "RECIPIENT_NOT_ALLOWLISTED",
    "OVER_BUDGET",
    "CONFLICTING_EVIDENCE_ID",
    "REPLAYED_NONCE",
    "POLICY_EXPIRED",
    "AGENT_REVOKED",
];

pub fn review(policy: &Policy, intent: &Intent, state: &LedgerState, now_ms: i64) -> Review {
    let mut reasons: Vec<String> = Vec::new();
    if state.revoked {
        reasons.push("AGENT_REVOKED".into());
    }
    if let Some(exp) = policy.expires_at_ms {
        if now_ms > exp {
            reasons.push("POLICY_EXPIRED".into());
        }
    }
    let amount_valid = intent.amount_cents > 0;
    if !amount_valid {
        reasons.push("INVALID_AMOUNT".into());
    }
    if intent.nonce.is_empty() || state.seen_nonces.contains(&intent.nonce) {
        reasons.push("REPLAYED_NONCE".into());
    }
    if !policy.allowlist.contains(&intent.recipient) {
        reasons.push("RECIPIENT_NOT_ALLOWLISTED".into());
    }
    let mut by_id: BTreeMap<&str, &str> = BTreeMap::new();
    let mut conflict = false;
    for item in &intent.evidence {
        if let Some(prev) = by_id.insert(&item.id, &item.hash) {
            if prev != item.hash {
                conflict = true;
            }
        }
    }
    let distinct_evidence = by_id.len();
    if conflict {
        reasons.push("CONFLICTING_EVIDENCE_ID".into());
    }
    if distinct_evidence < policy.min_distinct_evidence {
        reasons.push("INSUFFICIENT_EVIDENCE".into());
    }
    if amount_valid {
        let cap = policy.per_tx_cap_cents.unwrap_or(policy.budget_cents);
        if intent.amount_cents > cap || intent.amount_cents > policy.budget_cents {
            reasons.push("OVER_BUDGET".into());
        } else if state.spent_cents + intent.amount_cents > policy.budget_cents {
            reasons.push("CUMULATIVE_OVER_BUDGET".into());
        }
        if let Some(threshold) = policy.approval_threshold_cents {
            if intent.amount_cents >= threshold && !intent.owner_approved {
                reasons.push("OWNER_APPROVAL_MISSING".into());
            }
        }
    }
    reasons.sort();
    let decision = if reasons.iter().any(|r| BLOCK_REASONS.contains(&r.as_str())) {
        "BLOCK"
    } else if !reasons.is_empty() {
        "REVIEW"
    } else {
        "ALLOW"
    }
    .to_string();
    Review { decision, reasons, distinct_evidence, payment_executed: false }
}
