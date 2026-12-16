// Terminal 3 setup steps, run AFTER claiming a key (docs/SETUP-T3.md).
//   T3N_API_KEY=... node scripts/t3-setup.mjs connect     # prints tenant DID
//   T3N_API_KEY=... node scripts/t3-setup.mjs register    # registers WASM + creates map
//   T3N_API_KEY=... AGENT_DID=did:t3n:... node scripts/t3-setup.mjs grant
// Keys come from the environment only. Nothing here spends real money;
// testnet credits are covered by Terminal 3 during the grant period.

import { readFile } from "node:fs/promises";
import { connectTenant } from "../src/t3-client.mjs";

const cmd = process.argv[2];
const { sdk, t3n, tenant, tenantDid } = await connectTenant();
console.log("Connected as:", tenantDid);
await tenant.tenant.me();
console.log("tenant.tenant.me() OK");

const TAIL = "spendproof";
const VERSION = process.env.T3_CONTRACT_VERSION || "0.1.0";
const tenantId = tenantDid.slice("did:t3n:".length);
const contractName = `z:${tenantId}:${TAIL}`;

if (cmd === "register") {
  const wasmPath = process.env.WASM_PATH || "t3-contract/target/wasm32-wasip2/release/spendproof_t3.wasm";
  const result = await tenant.contracts.register({ tail: TAIL, version: VERSION, wasm: await readFile(wasmPath) });
  console.log(`registered ${contractName} contract_id=${result.contract_id} — save T3_CONTRACT_ID=${contractName}`);
  const acl = { writers: { only: [result.contract_id] }, readers: { only: [result.contract_id] } };
  try {
    await tenant.maps.create({ tail: TAIL, visibility: "private", ...acl });
    console.log(`created private map ${contractName}`);
  } catch (err) {
    if (!/already.?exists/i.test(String(err.message))) throw err;
    await tenant.maps.update(TAIL, acl);
    console.log(`map ${contractName} ACL moved to contract_id=${result.contract_id}`);
  }
} else if (cmd === "grant") {
  const agentDid = process.env.AGENT_DID;
  if (!agentDid) throw new Error("AGENT_DID is not set");
  // Grant the agent exactly one function: review. store-policy/forget stay owner-only.
  await t3n.updateMemberDelegation(
    sdk.fanOutGrant({ grantee: agentDid, contract_id: contractName, scopes: [], allowed_hosts: [] }, ["review"]),
  );
  console.log(`granted ${agentDid} -> ${contractName}:review`);
} else if (cmd !== "connect") {
  console.log("usage: node scripts/t3-setup.mjs connect|register|grant");
}
