// Terminal 3 integration layer (@terminal3/t3n-sdk, verified installed v5.48.0).
//
// Two modes, always labelled in API responses:
// - "t3-live":      AGENT_API_KEY + T3_CONTRACT_ID + T3_PII_DID are set; each
//                   review is an invoke() into the TEE contract, billed to the
//                   agent's own credit balance (docs: invoke-contract step 3).
// - "local-mirror": no T3 credentials yet; the identical policy engine runs
//                   locally. Consumes no credits, counts as no traction.
//
// Credentials come from the environment only — never from files in this repo.

export function t3ConfigFromEnv(env = process.env) {
  const cfg = {
    agentApiKey: env.AGENT_API_KEY || null,
    contractId: env.T3_CONTRACT_ID || null, // z:<tid>:spendproof
    contractVersion: env.T3_CONTRACT_VERSION || undefined,
    piiDid: env.T3_PII_DID || null, // the policy owner the agent acts for
    environment: env.T3_ENVIRONMENT || "testnet",
  };
  cfg.live = Boolean(cfg.agentApiKey && cfg.contractId && cfg.piiDid);
  return cfg;
}

export async function invokeT3Review(cfg, intent) {
  if (!cfg.live) throw new Error("t3-live mode requires AGENT_API_KEY, T3_CONTRACT_ID, T3_PII_DID");
  const sdk = await import("@terminal3/t3n-sdk");
  sdk.setEnvironment(cfg.environment);
  const version =
    cfg.contractVersion ?? (await sdk.getContractVersion(sdk.getNodeUrl(), cfg.contractId));
  const result = await sdk.invoke({
    baseUrl: sdk.getNodeUrl(),
    apiKey: cfg.agentApiKey,
    request: {
      contract_id: cfg.contractId,
      contract_version: version,
      function_name: "review",
      pii_did: cfg.piiDid,
      input: {
        recipient: intent.recipient,
        amount_cents: intent.amountCents,
        evidence: intent.evidence ?? [],
        owner_approved: intent.ownerApproved === true,
        nonce: intent.nonce,
      },
    },
  });
  return result;
}

// Authenticate as tenant and return the DID read back from the session
// (never derived by hand — docs quickstart warning).
export async function connectTenant(env = process.env) {
  const key = env.T3N_API_KEY;
  if (!key) throw new Error("T3N_API_KEY is not set (claim it at https://www.terminal3.io/claim-page)");
  const sdk = await import("@terminal3/t3n-sdk");
  const environment = env.T3_ENVIRONMENT || "testnet";
  sdk.setEnvironment(environment);
  const wasmComponent = await sdk.loadWasmComponent();
  const address = sdk.eth_get_address(key);
  const t3n = new sdk.T3nClient({
    trustAnchor: await sdk.resolveTrustAnchor(environment),
    wasmComponent,
    handlers: { EthSign: sdk.metamask_sign(address, undefined, key) },
  });
  await t3n.handshake();
  const did = await t3n.authenticate(sdk.createEthAuthInput(address));
  const tenant = new sdk.TenantClient({ t3n, tenantDid: did.value });
  return { sdk, t3n, tenant, tenantDid: did.value };
}
