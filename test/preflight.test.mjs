import { test } from "node:test";
import assert from "node:assert/strict";
import { preflight, affordableCalls } from "../src/preflight.mjs";

test("fits with reserve -> ALLOW", () => {
  const r = preflight({ balance: 555, perCall: 55, calls: 3 });
  assert.equal(r.decision, "ALLOW");
  assert.equal(r.needed, 165);
  assert.equal(r.left, 390);
});
test("a 5-credit agent cannot afford one 55-credit call -> BLOCK before it dies", () => {
  const r = preflight({ balance: 5, perCall: 55, calls: 1 });
  assert.equal(r.decision, "BLOCK");
  assert.equal(r.reason, "WILL_RUN_DRY");
});
test("fits but leaves no reserve for one more call -> BLOCK", () => {
  assert.equal(preflight({ balance: 120, perCall: 55, calls: 2 }).reason, "NO_RESERVE_LEFT");
});
test("over half of the balance -> REVIEW", () => {
  assert.equal(preflight({ balance: 400, perCall: 55, calls: 4 }).decision, "REVIEW");
});
test("caps are enforced", () => {
  assert.equal(preflight({ balance: 1000, perCall: 55, calls: 5, perTaskCap: 200 }).reason, "TASK_CAP_EXCEEDED");
  assert.equal(preflight({ balance: 1000, perCall: 55, calls: 5, dailyRemaining: 100 }).reason, "DAILY_CAP_EXCEEDED");
});
test("never guess: missing, negative or NaN numbers BLOCK", () => {
  for (const bad of [{ perCall: 55 }, { balance: 100 }, { balance: -1, perCall: 5 }, { balance: NaN, perCall: 5 }, { balance: 100, perCall: 5, calls: 0 }]) {
    assert.equal(preflight(bad).decision, "BLOCK");
    assert.equal(preflight(bad).reason, "INVALID_INPUT");
  }
});
test("affordableCalls keeps the reserve", () => {
  assert.equal(affordableCalls({ balance: 555, perCall: 55 }), 9);
  assert.equal(affordableCalls({ balance: 5, perCall: 55 }), 0);
  assert.equal(affordableCalls({ balance: 5, perCall: 0 }), null);
});
