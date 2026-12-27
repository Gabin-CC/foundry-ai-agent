# Session mutation guard — qualification handover


## Native refusals and loot

A correlated, unscoped `not_started` receipt is an error. The bridge only releases the pending intent when the MCP also returns the matching native pre-execution refusal, without partial data, warnings or transport uncertainty, and delivery completes. The operation ID remains spent. A new independent request can proceed. Existing sealed journals require operator review.

All loot commits need an executable preview for the exact arguments. For currency and descriptive loot, require the upstream schema marker `foundry:loot-preview-v1` before even sending a preview. Older servers could write on `apply=false`.

The upstream call budget is 450 seconds. A smaller outer request deadline can still interrupt the operation. Do not retry a timed-out write.

## Exact OpenCode version and decision

OpenCode v2.4.2 release is commit fc31a48 (https://github.com/anomalyco/opencode/releases/tag/v2.4.2).
The tagged packages/plugin/src/effect/tool.ts defines execute.before with tool, optional info, codemode, sessionID, agent, messageID, id and mutable input; execute.after exposes completed result or error; the before hook can reject. See https://github.com/anomalyco/opencode/blob/v2.4.2/packages/plugin/src/effect/tool.ts and https://github.com/anomalyco/opencode/blob/v2.4.2/packages/core/src/plugin/hooks.ts.
This is source evidence, not proof that every remote MCP route in the installed binary invokes the hook or that plugin loading is mandatory. Upstream issue https://github.com/anomalyco/opencode/issues/65742 reports a nested Code Mode hook regression in earlier V2 releases. Existing project disables codemode and execute, but the guard deliberately does not depend on these hooks or model instructions.

## Trust boundary

The trusted bridge creates one authenticated loopback-only MCP gateway per standalone execution. The child receives an ephemeral Basic credential and loopback URL via the same two config variables; upstream credentials stay in the bridge. Upstream SDK connection is bound to the exact world, sender, effective principal and rules audience. The existing individual player credential and Bubblewrap arguments/mounts are unchanged; GM retains the dedicated assistant identity, while the requesting GM ID is included in the operation fingerprint. The gateway itself lives in the trusted parent, not the player sandbox. This does not claim network namespace isolation: existing Bubblewrap shares the host network. Verify no alternative config, plugin, cached endpoint, raw credential, or executable bypass on the installed host. No fallback to the raw MCP URL.

The catalogue is the permission-filtered upstream catalogue; send_chat is denied and never advertised. The gateway checks sender role, player rules revision and upstream world/principal before calls and checks again before releasing results. This is not an atomic lock on human role changes; the upstream MCP independently checks its authenticated role. The gateway refuses mutations without the advertised operation_id contract. Read-only name/argument exceptions were reviewed against #185 tool-definitions.mjs, gm.mjs and tables.mjs; re-audit against the final consolidated catalogue. Unknown tools are potential mutations, not silently allowed reads. A preview or deterministic refusal without a positive receipt outside this read-only set can quarantine the session; do not infer safety from a bare successful response. In particular legacy non-document side effects or no-op actions without receipts need the final MCP contract verified.

## Durability and operation IDs

A canonical SHA-256 fingerprint includes world, requester, effective principal, audience, rules revision, conversation, trusted Foundry message ID, tool and arguments excluding supplied operation_id. Model IDs are optional aliases; conflicting aliases within one request are refused. Identical payload within one authorized request is one operation, even with a different model ID; a fresh user message can explicitly request an identical new roll. Semantically equivalent but differently expressed arguments are not automatically canonicalized beyond object key order. No model-provided ID can authorize a different request.
Before dispatch, an exclusive file and an immutable operation record are fsynced. A successful write requires a matching acknowledged business receipt without errors or reconciliation signals. The narrowly defined refusal above is never a successful write. Actual loss, malformed/missing receipt, mismatch or ambiguity retains the marker. Successful receipt remains fenced until HTTP response completion; interrupted delivery seals separately. Failure of an entire OpenCode execution after forwarding also seals. Role change suppresses private result and can conservatively seal. Errors after a warning do not erase it. No cached document result is replayed.
State directory: STATE_FILE + ".mutation-guard"; directories mode 0700, records mode 0600, keyed by hashed world/requester. pending.json and sealed.json prevent further writes for that requester/world even across role change and new conversation. No automatic clearing or restoration. Record-only IDs do not authorize replay. If an operator reconciles, stop the isolated service, compare agent records with MCP .operations and .mutation markers and actual Foundry state, archive evidence, then explicitly resolve the fence; never erase on restart. This is a conservative single-host bridge fence, not distributed locking or exactly-once proof. A distinct identity remains subject to MCP world-level quarantine.

## Offline tests

```sh
npm ci
npm test
node --test tests/transaction-outcome.test.mjs tests/session-mutation-guard.test.mjs tests/session-gateway.test.mjs
```

CI invokes the same full suite on Node 20, 22, 24 and 26. Synthetic HTTP peer binds 127.0.0.1 only; no models, campaigns, external credentials or live Foundry. Initial CI 48648071511 found a formatting-sensitive pre-existing request-timeout assertion after refactor; format restored, not timeout behavior changed. Follow latest exact SHA CI before advancing.

## Installed server release gates (operator only)

1. Verify installed OpenCode binary exact version and SHA; check standalone config resolution inside existing Bubblewrap using synthetic player credentials/fixtures. Verify no direct Foundry credential/endpoint or alternate MCP config is reachable by child. Confirm the gateway's ephemeral port is reachable under unchanged sandbox networking.
2. Run #57 real qualification against final paired MCP candidate, authorized staging world, dedicated identities and free/zero-cost model only. Correlate actual upstream operation IDs and receipts with real Foundry state and gateway state. Do not equate synthetic peer tests with live qualification.
3. Inject transport loss after the upstream writes, later OpenCode error event, process exit, role changes before/during requests, restart with pending receipt, duplicate payload with changed model ID, collision and concurrent requests. Verify no second mutation reaches upstream after uncertainty and no privileged output crosses role boundary.
4. Verify read-only and preview exceptions, all potentially mutating public routes (including chat-producing rolls and GM actions), no-op receipt behavior, unsupported/legacy tool rejection, and no bypass through Code Mode. Verify operator reconciliation with actual journal and Foundry state.
5. Check full CI on exact head; no main merge or deployment solely from CI.

OpenCode binary and Bubblewrap actual installed behavior, live Foundry, provider and final candidate catalogue remain unqualified.
