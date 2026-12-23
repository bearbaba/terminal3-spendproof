import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize, CASES } from "../scripts/measure-costs.mjs";
test("summarize computes min/avg/max/median", () => {
  assert.deepEqual(summarize([50, 60, 55]), { n: 3, min: 50, max: 60, avg: 55, median: 55 });
  assert.deepEqual(summarize([]), { n: 0 });
});
test("cases give unique nonces and the expected recipients", () => {
  const a = CASES.allow(), b = CASES.block();
  assert.equal(a.recipient, "api.vendor.example");
  assert.notEqual(a.nonce, CASES.allow().nonce);
  assert.equal(b.recipient, "unknown.example");
});
