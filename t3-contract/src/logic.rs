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

#[derive(Serialize, Deserialize, Clone, Default)]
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

#[cfg(test)]
mod tests {
    use super::*;

    fn policy() -> Policy {
        Policy {
            budget_cents: 50_000,
            per_tx_cap_cents: Some(20_000),
            approval_threshold_cents: Some(10_000),
            min_distinct_evidence: 2,
            allowlist: vec!["api.vendor.example".into()],
            expires_at_ms: None,
        }
    }
    fn intent(amount: i64) -> Intent {
        Intent {
            recipient: "api.vendor.example".into(),
            amount_cents: amount,
            evidence: vec![
                Evidence { id: "ev-1".into(), hash: "h1".into() },
                Evidence { id: "ev-2".into(), hash: "h2".into() },
            ],
            owner_approved: false,
            nonce: "n-1".into(),
        }
    }
    fn fresh() -> LedgerState { LedgerState::default() }

    #[test]
    fn clean_spend_allows_and_never_pays() {
        let r = review(&policy(), &intent(4_200), &fresh(), 0);
        assert_eq!(r.decision, "ALLOW");
        assert!(!r.payment_executed);
        assert_eq!(r.distinct_evidence, 2);
    }
    #[test]
    fn stranger_recipient_blocks() {
        let mut i = intent(4_200);
        i.recipient = "totally-legit.example".into();
        let r = review(&policy(), &i, &fresh(), 0);
        assert_eq!(r.decision, "BLOCK");
        assert!(r.reasons.contains(&"RECIPIENT_NOT_ALLOWLISTED".to_string()));
    }
    #[test]
    fn swapped_invoice_blocks() {
        let mut i = intent(4_200);
        i.evidence.push(Evidence { id: "ev-1".into(), hash: "SWAPPED".into() });
        let r = review(&policy(), &i, &fresh(), 0);
        assert_eq!(r.decision, "BLOCK");
        assert!(r.reasons.contains(&"CONFLICTING_EVIDENCE_ID".to_string()));
    }
    #[test]
    fn duplicate_evidence_does_not_count_twice() {
        let mut i = intent(4_200);
        i.evidence = vec![
            Evidence { id: "ev-1".into(), hash: "h1".into() },
            Evidence { id: "ev-1".into(), hash: "h1".into() },
        ];
        let r = review(&policy(), &i, &fresh(), 0);
        assert_eq!(r.decision, "REVIEW");
        assert_eq!(r.distinct_evidence, 1);
    }
    #[test]
    fn split_drain_reviews_on_cumulative_budget() {
        let mut s = fresh();
        s.spent_cents = 45_000;
        let mut i = intent(19_000);
        i.owner_approved = true;
        let r = review(&policy(), &i, &s, 0);
        assert_eq!(r.decision, "REVIEW");
        assert!(r.reasons.contains(&"CUMULATIVE_OVER_BUDGET".to_string()));
    }
    #[test]
    fn over_cap_blocks() {
        let mut i = intent(20_001);
        i.owner_approved = true;
        assert_eq!(review(&policy(), &i, &fresh(), 0).decision, "BLOCK");
    }
    #[test]
    fn threshold_without_owner_approval_reviews() {
        let r = review(&policy(), &intent(10_000), &fresh(), 0);
        assert_eq!(r.decision, "REVIEW");
        assert!(r.reasons.contains(&"OWNER_APPROVAL_MISSING".to_string()));
    }
    #[test]
    fn replayed_nonce_blocks() {
        let mut s = fresh();
        s.seen_nonces.push("n-1".into());
        assert_eq!(review(&policy(), &intent(4_200), &s, 0).decision, "BLOCK");
    }
    #[test]
    fn revoked_and_expired_block() {
        let mut s = fresh();
        s.revoked = true;
        assert_eq!(review(&policy(), &intent(4_200), &s, 0).decision, "BLOCK");
        let mut p = policy();
        p.expires_at_ms = Some(100);
        assert_eq!(review(&p, &intent(4_200), &fresh(), 101).decision, "BLOCK");
    }
    #[test]
    fn invalid_amount_blocks() {
        assert_eq!(review(&policy(), &intent(0), &fresh(), 0).decision, "BLOCK");
        assert_eq!(review(&policy(), &intent(-5), &fresh(), 0).decision, "BLOCK");
    }
}
