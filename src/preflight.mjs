// Preflight budget check for a Terminal 3 agent: decide BEFORE the run whether the credits will last.
// Pure function, no network. Feed it your agent's balance (token.get-balance) and a per-call cost
// you measured (scripts/measure-costs.mjs writes evidence/measured-costs.json).
//
//   preflight({ balance: 555, perCall: 55, calls: 3 })  -> { decision: "ALLOW", needed: 165, left: 390, ... }
//
// Decisions: ALLOW (fits with reserve), REVIEW (fits but uses over half the balance), BLOCK (will run dry,
// exceeds a cap, or the inputs are not trustworthy). Unknown/invalid numbers always BLOCK: never guess a cost.

export function preflight({ balance, perCall, calls = 1, reserveCalls = 1, perTaskCap = Infinity, dailyRemaining = Infinity }) {
  const bad = [balance, perCall, calls, reserveCalls].some((n) => typeof n !== "number" || !Number.isFinite(n) || n < 0);
  if (bad || calls < 1) return { decision: "BLOCK", reason: "INVALID_INPUT", needed: null, left: null };
  const needed = round(perCall * calls);
  const reserve = round(perCall * reserveCalls);
  const left = round(balance - needed);
  const base = { needed, left, reserve, perCall, calls };
  if (needed > perTaskCap) return { ...base, decision: "BLOCK", reason: "TASK_CAP_EXCEEDED" };
  if (needed > dailyRemaining) return { ...base, decision: "BLOCK", reason: "DAILY_CAP_EXCEEDED" };
  if (left < 0) return { ...base, decision: "BLOCK", reason: "WILL_RUN_DRY" };
  if (left < reserve) return { ...base, decision: "BLOCK", reason: "NO_RESERVE_LEFT" };
  if (needed > balance / 2) return { ...base, decision: "REVIEW", reason: "OVER_HALF_OF_BALANCE" };
  return { ...base, decision: "ALLOW", reason: "OK" };
}

const round = (n) => Math.round(n * 1e6) / 1e6;

// How many calls can this balance afford while keeping the reserve?
export function affordableCalls({ balance, perCall, reserveCalls = 1 }) {
  if (![balance, perCall, reserveCalls].every((n) => Number.isFinite(n) && n >= 0) || perCall === 0) return null;
  return Math.max(0, Math.floor(balance / perCall) - reserveCalls);
}
