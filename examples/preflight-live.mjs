// Read your agent's REAL balance from Terminal 3, then decide before calling the contract.
//   AGENT_API_KEY=... T3_CONTRACT_ID=... T3_PII_DID=... node examples/preflight-live.mjs 3
// (3 = how many review calls you plan). The per-call cost comes from evidence/measured-costs.json
// (run scripts/measure-costs.mjs first); without it this refuses to guess.
import { readFile } from "node:fs/promises";
import { preflight } from "../src/preflight.mjs";
import { t3ConfigFromEnv, invokeT3Review } from "../src/t3-client.mjs";

const calls = Number(process.argv[2] ?? 1);
const cfg = t3ConfigFromEnv();
if (!cfg.live) throw new Error("set AGENT_API_KEY, T3_CONTRACT_ID and T3_PII_DID");

let perCall;
try { const m = JSON.parse(await readFile("evidence/measured-costs.json", "utf8")); perCall = Math.max(m.allow.max, m.block.max); }
catch { console.error("No evidence/measured-costs.json: run scripts/measure-costs.mjs first. Not guessing."); process.exit(2); }

const sdk = await import("@terminal3/t3n-sdk");
sdk.setEnvironment(cfg.environment);
const address = sdk.eth_get_address(cfg.agentApiKey);
const t3n = new sdk.T3nClient({
  trustAnchor: await sdk.resolveTrustAnchor(cfg.environment),
  wasmComponent: await sdk.loadWasmComponent(),
  handlers: { EthSign: sdk.metamask_sign(address, undefined, cfg.agentApiKey) },
});
await t3n.handshake();
await t3n.authenticate(sdk.createEthAuthInput(address));
const balance = (await t3n.getBalance()).available / (sdk.BASE_UNITS_PER_TOKEN ?? 1);

const verdict = preflight({ balance, perCall, calls });
console.log(JSON.stringify(verdict));
if (verdict.decision === "BLOCK") process.exit(1);
for (let i = 0; i < calls; i++) await invokeT3Review(cfg, { recipient: "api.vendor.example", amountCents: 4200, nonce: `pf-${Date.now()}-${i}`, evidence: [{ id: "a", hash: "h1" }, { id: "b", hash: "h2" }] });
console.log("done", calls, "calls");
