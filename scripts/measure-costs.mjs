// Measure what a Terminal 3 contract call really costs, from the node's own credit ledger.
//
//   AGENT_API_KEY=... T3_CONTRACT_ID=z:<tid>:spendproof T3_PII_DID=did:t3n:... \
//     node scripts/measure-costs.mjs [--allow 4] [--block 3] [--out evidence]
//
// Spends TEST credits only (testnet). Reads the agent's balance before and after every call
// (token.get-balance) and the charge rows (token.get-usage), then writes a JSON report.
// Keys are read from the environment only and are never printed or written.
// It stops early when the balance is below ~1.2x the largest cost seen, so it never drives the agent to zero.

import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { t3ConfigFromEnv, invokeT3Review } from "../src/t3-client.mjs";

export function summarize(costs) {
  if (!costs.length) return { n: 0 };
  const sorted = [...costs].sort((a, b) => a - b);
  const sum = costs.reduce((a, b) => a + b, 0);
  return { n: costs.length, min: sorted[0], max: sorted[sorted.length - 1], avg: +(sum / costs.length).toFixed(4),
           median: sorted[Math.floor(sorted.length / 2)] };
}

// Same shape as docs/examples: allowlisted recipient with two evidence hashes (ALLOW), or a stranger (BLOCK).
export const CASES = {
  allow: () => ({ recipient: "api.vendor.example", amountCents: 4200, ownerApproved: false, nonce: randomUUID(),
    evidence: [{ id: "invoice-1", hash: "sha256:" + "a".repeat(64) }, { id: "quote-1", hash: "sha256:" + "b".repeat(64) }] }),
  block: () => ({ recipient: "unknown.example", amountCents: 4200, ownerApproved: false, nonce: randomUUID(),
    evidence: [{ id: "invoice-1", hash: "sha256:" + "a".repeat(64) }, { id: "quote-1", hash: "sha256:" + "b".repeat(64) }] }),
};

function arg(name, def) {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : def;
}

async function connectAs(key, env) {
  const sdk = await import("@terminal3/t3n-sdk");
  sdk.setEnvironment(env);
  const wasmComponent = await sdk.loadWasmComponent();
  const address = sdk.eth_get_address(key);
  const t3n = new sdk.T3nClient({
    trustAnchor: await sdk.resolveTrustAnchor(env),
    wasmComponent,
    handlers: { EthSign: sdk.metamask_sign(address, undefined, key) },
  });
  await t3n.handshake();
  const did = await t3n.authenticate(sdk.createEthAuthInput(address));
  return { sdk, t3n, did: did.value };
}

async function main() {
  const cfg = t3ConfigFromEnv();
  if (!cfg.live) throw new Error("set AGENT_API_KEY, T3_CONTRACT_ID and T3_PII_DID");
  const { sdk, t3n, did } = await connectAs(cfg.agentApiKey, cfg.environment);
  const unit = sdk.BASE_UNITS_PER_TOKEN ?? 1;
  const toTok = (n) => n / unit;
  const bal = async () => toTok((await t3n.getBalance()).available);

  const plan = [...Array(+arg("allow", 4))].map(() => "allow").concat([...Array(+arg("block", 3))].map(() => "block"));
  const start = await bal();
  const rows = [];
  let maxCost = 0, cur = start;
  for (const kind of plan) {
    if (maxCost && cur < maxCost * 1.2) { rows.push({ kind, skipped: "balance below 1.2x max observed cost" }); break; }
    const before = await bal();
    const t0 = Date.now();
    let outcome = "ok", errName = null;
    try { await invokeT3Review(cfg, CASES[kind]()); }
    catch (e) { outcome = "error"; errName = String(e?.name || "Error") + ": " + String(e?.message || "").replace(/[A-Za-z0-9+/=_-]{32,}/g, "[redacted]").slice(0, 140); }
    const after = await bal();
    const cost = +(before - after).toFixed(6);
    cur = after; maxCost = Math.max(maxCost, cost);
    rows.push({ kind, outcome, errName, ms: Date.now() - t0, before, after, cost });
    await new Promise((r) => setTimeout(r, 1000));
  }
  let ledger = [];
  try {
    const page = await t3n.getUsage({ limit: 50, kinds: ["charge"] });
    ledger = page.entries.map((e) => ({ seq: e.seq_no, amount: toTok(e.amount), reason: e.reason ?? null, note: e.note ?? null, ts: e.timestamp_ms }));
  } catch (e) { ledger = [{ error: String(e?.name || "Error") }]; }

  const report = {
    generatedAt: new Date().toISOString(), environment: cfg.environment, agentDid: did, contract: cfg.contractId,
    unit: "test credits", startBalance: start, endBalance: cur,
    summary: {
      allow: summarize(rows.filter((r) => r.kind === "allow" && r.outcome === "ok").map((r) => r.cost)),
      block: summarize(rows.filter((r) => r.kind === "block" && r.outcome === "ok").map((r) => r.cost)),
      all: summarize(rows.filter((r) => r.outcome === "ok").map((r) => r.cost)),
    },
    rows, ledgerCharges: ledger,
  };
  const dir = arg("out", "evidence");
  await mkdir(dir, { recursive: true });
  const file = `${dir}/cost-measurements-${Date.now()}.json`;
  await writeFile(file, JSON.stringify(report, null, 2));
  if (report.summary.allow.n && report.summary.block.n) {
    await writeFile(`${dir}/measured-costs.json`, JSON.stringify({
      generatedAt: report.generatedAt, environment: report.environment, unit: report.unit,
      startBalance: start, endBalance: cur, allow: report.summary.allow, block: report.summary.block }, null, 2));
    console.log("wrote", `${dir}/measured-costs.json (the demo page reads this file)`);
  }
  console.log(JSON.stringify(report.summary, null, 2));
  console.log("wrote", file);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error("measure failed:", String(e?.name || "Error")); process.exit(1); });
