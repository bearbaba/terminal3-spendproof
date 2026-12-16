# SpendProof × Terminal 3 — static demo

Live: https://bearbaba.github.io/terminal3-spendproof/

GitHub Pages has no API server, so this page runs the identical deterministic
policy engine in your browser against the published demo policy, clearly
labelled **static demo**. No Terminal 3 enclave is involved, nothing is sealed,
and clicks here are not traction. The full project (Node server, local-mirror
mode, TEE client, tests) runs from the source workspace; `paymentExecuted`
is always false.
