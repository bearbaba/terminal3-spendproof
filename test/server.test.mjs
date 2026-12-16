import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/server.mjs";

let server, base;
before(async () => {
  ({ server } = createApp({ analyticsFile: null, env: {} }));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = async (body) =>
  (await fetch(`${base}/api/review`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();

test("health reports local-mirror honestly without T3 credentials", async () => {
  const h = await (await fetch(`${base}/api/health`)).json();
  assert.deepEqual(h, { ok: true, mode: "local-mirror", paymentExecuted: false });
});

test("review endpoint: ALLOW clean, BLOCK stranger, policy never leaks", async () => {
  const ok = await post({ agentDid: "did:t3n:tester", recipient: "api.vendor.example", amountCents: 4200,
    evidence: [{ id: "i1", hash: "h1" }, { id: "q1", hash: "h2" }], nonce: "t-1" });
  assert.equal(ok.decision, "ALLOW");
  assert.equal(ok.mode, "local-mirror");
  const bad = await post({ recipient: "evil.example", amountCents: 4200,
    evidence: [{ id: "i1", hash: "h1" }, { id: "q1", hash: "h2" }], nonce: "t-2", preset: true });
  assert.equal(bad.decision, "BLOCK");
  assert.ok(!JSON.stringify([ok, bad]).includes("50000"));
});

test("analytics endpoint separates demo clicks from unique DIDs", async () => {
  const a = await (await fetch(`${base}/api/analytics`)).json();
  assert.equal(a.uniqueDids, 1);
  assert.equal(a.demoClicksNotUsers, 1);
  assert.equal(a.byMode["t3-live"], 0);
});

test("demo page serves", async () => {
  const html = await (await fetch(`${base}/`)).text();
  assert.ok(html.includes("SpendProof"));
});
