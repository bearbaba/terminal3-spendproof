# Kịch bản video demo ≤3 phút (quay màn hình thật, giọng đọc AI được phép)

Nguyên tắc: hình thật (terminal + web demo live), không hình AI. Quay sau khi
t3-live để có DID/contract thật trên màn hình. Tổng ~2:40.

| Mốc | Hình | Lời đọc (EN) |
|---|---|---|
| 0:00–0:15 | Demo page, badge mode=t3-live | "Your AI agent can spend money. It can also read its own spending rules — so it can probe the cap, split payments, and swap invoices. SpendProof on Terminal 3 seals the rules where the agent can't see them." |
| 0:15–0:40 | Terminal: `npm test` 18/18; `node demo.mjs` chạy 8 kịch bản | "The policy engine: integer cents, allowlist, caps, cumulative split-drain, distinct evidence, replay protection. Eighteen tests, all green. The gate never pays — paymentExecuted is false on every receipt." |
| 0:40–1:10 | Demo: Clean purchase → ALLOW + receipt; Unknown recipient → BLOCK | "A clean forty-two dollar purchase with invoice and quote evidence: ALLOW, with a hash-chained receipt. An unknown recipient: BLOCK. Notice what the agent never receives — the budget and the allowlist stay sealed in the TEE." |
| 1:10–1:40 | Demo: Swapped invoice → BLOCK CONFLICTING_EVIDENCE_ID; Split drain ×2 → ALLOW rồi REVIEW CUMULATIVE | "Swap the invoice after approval — same ID, new hash — BLOCK. Split one big purchase into small ones: the cumulative ledger catches the drain and sends it to a human. REVIEW, not silent approval." |
| 1:40–2:05 | Terminal: connect DID thật, register output, agent gọi store-policy → 403 | "This runs on Terminal 3: tenant DID from the authenticated session, contract z-spendproof registered, and the agent is granted exactly one function. Try to rewrite the policy as the agent — forbidden, before our code even runs." |
| 2:05–2:30 | Dashboard /api/analytics + activity log T3 | "Traction, honestly: unique DIDs hashed, demo clicks counted separately and never as users, local runs separated from credit-consuming TEE runs. This is Terminal 3's own activity log of our review calls." |
| 2:30–2:40 | Demo page + link | "SpendProof × Terminal 3. Try to break the gate — link below. Tagging @terminal3io." |

Checklist quay: ẩn API key khỏi màn hình/terminal history; số traction đọc
đúng số trên dashboard hôm quay; không hứa lợi nhuận; phụ đề EN.
