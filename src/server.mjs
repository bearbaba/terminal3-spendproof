// Zero-dependency HTTP server: public demo + review API + traction dashboard.
//
// POST /api/review   {agentDid, recipient, amountCents, evidence, ownerApproved, nonce, preset?}
// GET  /api/analytics  traction summary (hashed DIDs, demo clicks separate)
// GET  /api/health     {ok, mode}
// GET  /               demo page
//
// The demo policy below stands in for the owner's TEE-sealed policy. It is
// deliberately NOT returned by any endpoint: visitors (like agents) only ever
// see decisions and reason codes.

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { SpendLedger } from "./policy.mjs";
import { Analytics } from "./analytics.mjs";
import { t3ConfigFromEnv, invokeT3Review } from "./t3-client.mjs";

const here = dirname(fileURLToPath(import.meta.url));

// Demo owner's sealed policy (in production this lives only inside the TEE).
const DEMO_POLICY = {
  budgetCents: 50_000, // $500 period budget
  perTxCapCents: 20_000, // $200 per transaction
  approvalThresholdCents: 10_000, // >= $100 needs owner approval
  minDistinctEvidence: 2,
  allowlist: ["api.vendor.example", "data.provider.example", "compute.cloud.example"],
};

export function createApp({ analyticsFile = process.env.ANALYTICS_FILE || join(here, "..", "evidence", "analytics.json"), env = process.env } = {}) {
  const ledger = new SpendLedger();
  const analytics = new Analytics(analyticsFile);
  const t3 = t3ConfigFromEnv(env);
  const mode = t3.live ? "t3-live" : "local-mirror";
  const indexHtml = readFileSync(join(here, "..", "public", "index.html"), "utf8");

  async function handleReview(body) {
    const intent = {
      agentDid: typeof body.agentDid === "string" && body.agentDid ? body.agentDid : null,
      recipient: body.recipient,
      amountCents: body.amountCents,
      evidence: Array.isArray(body.evidence) ? body.evidence : [],
      ownerApproved: body.ownerApproved === true,
      nonce: typeof body.nonce === "string" && body.nonce ? body.nonce : `srv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    };
    if (body.preset === true) analytics.recordDemoClick();

    let result;
    if (mode === "t3-live") {
      const raw = await invokeT3Review(t3, intent);
      result = raw?.result ?? raw;
    } else {
      result = ledger.review(DEMO_POLICY, { ...intent, agentDid: intent.agentDid ?? "anonymous-demo" });
    }
    // A preset click with no DID is a demo click, never a user. Only calls
    // carrying a real DID grow uniqueDids.
    analytics.recordReview({ did: intent.agentDid, decision: result.decision, mode });
    return { mode, decision: result.decision, reasons: result.reasons, distinctEvidence: result.distinctEvidence, receipt: result.receipt, paymentExecuted: false };
  }

  const server = createServer(async (req, res) => {
    const send = (status, type, payload) => {
      res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
      res.end(payload);
    };
    try {
      const url = new URL(req.url, "http://localhost");
      if (req.method === "GET" && url.pathname === "/") return send(200, "text/html; charset=utf-8", indexHtml);
      if (req.method === "GET" && url.pathname === "/api/health")
        return send(200, "application/json", JSON.stringify({ ok: true, mode, paymentExecuted: false }));
      if (req.method === "GET" && url.pathname === "/api/analytics")
        return send(200, "application/json", JSON.stringify({ mode, ...analytics.summary() }, null, 2));
      if (req.method === "POST" && url.pathname === "/api/review") {
        let raw = "";
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 65_536) return send(413, "application/json", JSON.stringify({ error: "body too large" }));
        }
        const body = JSON.parse(raw || "{}");
        return send(200, "application/json", JSON.stringify(await handleReview(body), null, 2));
      }
      return send(404, "application/json", JSON.stringify({ error: "not found" }));
    } catch (err) {
      return send(400, "application/json", JSON.stringify({ error: String(err.message ?? err) }));
    }
  });
  return { server, analytics, ledger, mode };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT || 4173);
  const { server, mode } = createApp();
  server.listen(port, () => console.log(`SpendProof x Terminal 3 demo on http://localhost:${port} (mode=${mode})`));
}
