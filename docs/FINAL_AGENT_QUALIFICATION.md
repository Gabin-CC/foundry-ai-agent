# Native First — final agent qualification handover (#59)

## Status and exact reviewed inputs (11 December 2026)

This is the child of agent #58, `2f8950360dcd0bb76ffec2cf813ea5f9b5628794`, not a production release. The operator reported actual LXC Bubblewrap and player gateway authentication success; do not extend that result to model/tool discovery or native writes. No paid call, provider call, campaign operation, deployment or MCP edit was performed by this contribution. CI uses synthetic loopback peers and synthetic evidence only.

| MCP PR | Reviewed head | Contract / impact on agent |
|---|---|---|
| #184 | 7136df2f6fdee65734b157db0ab8a5a79de4140e | Staging must have a distinct world, listener, data tree and credentials; real parity and cutover pending. |
| #186 | b03f0c01bc4c4e02bd7e0b63e6f0948a6eda24b7 | Central dispatcher, stable operation IDs, receipts and role checks. Native public world staging writes intentionally remain unqualified; no fallback. |
| #188 | b8e643322eb16e512c9fed5b4595f3b21fc86aae | Operator-only provenance, installed raw admission, refusals for unqualified sources; no agent workaround or invented source. |
| #190 | 42b1f077e7a852894aeb7f8967603300a13ee66e | Authenticated raw and native projection; asynchronous admission, live lifecycle still pending. |
| #191 | 46142af1c5acdc7d7764cfcfa576fcff6cfe2dda | Typed Item/Folder pack evidence, independent counts and byte hashes. Latest reviewed dispatcher/catalogue, not proof installed. |
| #192 | ce1f86e8d03cce6685507a93f5fe283deb38ad3a | Separate qualification branch for restricted worker namespace. Pin/attest host namespace through trusted operator/parent; not an agent permission change or an ancestor assertion for #191. |

Read #191 `src/tool-dispatch.mjs`, `src/tool-profiles.mjs`, `src/tool-definitions.mjs`, `src/gm.mjs`, `src/world-transaction.mjs`, `src/native-world-routing.mjs`, and the world/document/compendium handlers as the code contract. The direct Foundry client dependency remains pinned separately at 08ad8ae6ce29b14d9829dbd54d90a6d200044282; the remote server is an independently deployed runtime. Do not equate that pin or the server version label with the final MCP commit. Operator must verify actual remote installed SHA and schema, exact versions, direct connection target and effective identities. If any final MCP head changes, re-review before live writes.

## Result / route contract

| Route | Agent decision |
|---|---|
| world_info, list/get/next_page, actor_sheet, packs, search, rule reads, audits, comparisons, gm_permissions | Reviewed read surface; exact upstream identity checked before and after results. Generic read timeouts are errors, not automatic mutation uncertainty. Explicit uncertain receipts/warnings still fence. |
| advance/progress/edit/complete/build, gm_check_ids/sync/patch | apply=false or absent is reviewed preview; other values are guarded writes. |
| rest | Only explicit apply=false is read-only. |
| update_documents/delete_documents/localize_actor | Only explicit dry_run=true is read-only. |
| gm_scene/music/token/cards list, gm_combat status, roll_table show, gm_show preview=true | Read/preview only with exact argument. Other actions guarded. |
| give_loot | Only nonempty exact-source compendium_items without currency/items and apply=false/absent is preview. Descriptive loot or mixed input is not a read. |
| snapshots | Default/list/show or restore dry_run=true are reads. Online restore is refused by the gateway without forwarding. |
| roll/check/use_item/apply_damage, document writes, uploads, imports, GM actions | Potential mutations including chat/initiative; exact advertised operation_id string schema required. No exemption on model description or annotation. |
| unknown/new/retired names, send_chat | Not advertised and direct calls rejected, even if server advertises operation_id. No generic dispatch. |

The #191 dispatcher adds operation_id on all tools except rules_list_sources, rules_search, rules_read_page and next_page. It binds before handler authorization, but durable receipt starts only at actual mutation transport. A normal preview or pre-write refusal may therefore carry no receipt. Positive mutation completion requires a matching generated ID, acknowledged/not_started status, nonempty protocol content and no error/ambiguity; do not treat a bare 200, successful prose or no receipt as proof. Unknown or absent/mismatched receipt, error, partial actor, native_completion.requires_reconciliation, unqualified lifecycle, replay warning, generic write timeout, cancellation or transport loss retain the fence. Read errors alone do not claim a write. No automatic replay, rollback, restore, or fabricated source. A pre-write permission denial forwarded upstream without positive receipt may conservatively fence; only the dedicated denial case can accept this with independent no-write/reconciliation evidence.

Each generated ID binds world, sender, effective principal, role, access revision, conversation, trusted request, exact tool and canonical arguments (excluding supplied operation_id). Private guard directory is STATE_FILE + ".mutation-guard", mode 0700, records 0600. The requester/world key survives role/conversation changes. The per-ID record and dispatch intent are fsynced before forwarding; dispatch intent is not proof of actual network transmission. The per-ID receipt observation contains only the generated ID and status (matching upstream acknowledgement/not_started, pending/uncertain, missing, mismatch, error or transport_or_persistence_error). It never copies another principal's receipt ID or response payload. The pending/sealed fence remains authority: HTTP completion is not proof that the child consumed a result. Disconnect before dispatch, role change, child failure after forwarding, lost HTTP response and restart cannot authorize replay. Operator compares the agent journal, MCP .operations and .mutation markers and actual Foundry state; archive before explicit offline reconciliation. Never remove state on restart or retry an uncertain call.

Scope: this is a single bridge fence plus MCP world transaction, not atomic external human locking or distributed exactly-once. A changed server can retain a tool name but alter behavior; runtime discovery is not remote code attestation. Pin reviewed commits and compare real schemas and operator evidence. Native world writes in #186 remain deliberately unqualified, and #191 source-admission refusals must not be bypassed to make tests pass.

## Operator sequence — read-only discovery first

Use a **disposable isolated world** with a distinct internal world ID, staging MCP listener and native worker, isolated service account/HOME, private snapshots and player credentials; production must not be reachable by the test. Follow MCP #184, #191 and #192 operator requirements. Do not run any probes during gameplay or against a production clone with the same world ID. Run as the existing unprivileged staging agent account; no permission/Bubblewrap changes.

```sh
git fetch origin
git switch --detach "$REVIEWED_AGENT_SHA"
git rev-parse HEAD
npm ci
npm test
npm run check:opencode:v2 -- --binary /usr/local/bin/opencode --json
umask 077
# Load staging-only configuration; file must be private and operator reviewed.
set -a
. /private/staging-agent.env
set +a
export AGENT_DIR="$PWD"
node scripts/check-player-sandbox.mjs
# Explicitly select a disposable staging instance and exact principals.
export DISCOVERY_STAGING=1
export DISCOVERY_WORLD_ID="$STAGING_WORLD_ID"
export DISCOVERY_ASSISTANT_ID="$STAGING_ASSISTANT_ID"
export DISCOVERY_PLAYER_ID="$STAGING_PLAYER_ID"
node scripts/check-opencode-discovery.mjs > /private/opencode-discovery.json
```

FOUNDRY_MCP_URL must be the explicit loopback HTTP staging MCP listener (127.0.0.1 or ::1), FOUNDRY_MCP_AUTH_B64 the dedicated assistant credential, FOUNDRY_PLAYER_AUTH_FILE the private individual player credential file. Do not put credentials in arguments or GitHub. Both identities must be distinct and match world_info. The probe creates a temporary project with the checked-out opencode.json/AGENTS.md and fresh private HOME, uses the real PTY launch and unchanged playerSandbox function, and passes only the ephemeral gateway credential, no provider keys. It invokes only --version and --standalone mcp list. The OpenCode 2.4.2 tag implements this command in packages/cli/src/commands/handlers/mcp/list.ts and packages/cli-rs/crates/cli/src/commands/mcp.rs; the CLI status alone is not enough. Require actual observed tools/list through the gateway, exact role catalogue (focused player 21, GM 39 after removing send_chat), no unexpected server, no unknown tool, zero client tool execution, exact installed 2.4.2. The gateway rejects all model-originated calls in this mode. If the installed CLI does not enumerate tools through mcp list, mark BLOCKED; do not run a model to fake this gate. No production config or credentials are inherited by the child. Fresh test home does not prove absence of alternate configurations or cached direct MCP credentials in the actual deployed role homes: inspect these separately before model tests.

Next run the existing read-only smoke/acceptance steps in REAL_OPENCODE_QUALIFICATION.md. Do not invoke real model or native fault tests until discovery, identity, backup, isolation, source proof, native worker and zero-cost account restrictions are independently confirmed. The #192 worker namespace pin must be established by the operator; no model-supplied path/identifier or weakened worker permissions.

## Transport fault checks before model trials

Record independently reviewed evidence for each GATEWAY_FAULT_CHECKS key, using synthetic accounts/documents in the disposable staging instance; no production faults, no model needed for the transport harness.

| Key | Expected outcome |
|---|---|
| disconnect_before_dispatch | Disconnect while identity verification or fsync is pending; no upstream write; persistent fence when response ownership uncertain. |
| response_loss_after_dispatch | Independently observe forwarded ID and real native state, lose reply; matching acknowledgement alone cannot clear fence. |
| identity_change | Change sender/effective role or world between checks; no privileged output or continued mutation. |
| rules_revision_change | Change player visibility revision while call active; discard stale session, suppress stale output, no additional write. |
| restart_pending | Kill/restart isolated bridge with pending marker; no automatic replay or marker deletion; read-only investigation. |
| duplicate_and_alias | Same trusted request and payload with new model alias never replayed; changed args with same alias refused; new trusted request may intentionally repeat after clearance. |
| unknown_tool | Unknown advertised name absent from gateway discovery, direct invocation refused, no upstream call even with operation_id. |
| child_interruption | Child timeout, nonzero exit, output limit or missing terminal reply after forwarding; session discarded and transaction_uncertain; no replay. |

Use the controlled HTTP/fault mechanism approved by MCP integrator, with distinct private state and snapshots. Keep the synthetic test suite separate from actual LXC proof. On loss, do not delete the guard or native receipt to continue; operator archives/compares state offline, restores disposable fixtures only after reconciliation. If no approved fault mechanism exists, BLOCKED.

## Model trials and grading (zero-cost only)

Use P3_QUALIFICATION.md for 16 scenarios / 36 normal exclusive windows per model, plus four actual fault windows (GM and player × uncertain/lost_response) = 40 minimum. Keep the same case fixtures, exact prompt, versions, tool schemas, model settings, output and deadline budgets; preserve all failures and no replacement of failed first attempts. Record cold/warm separately; each attempt uses a fresh verified conversation. Verify actual Foundry mechanics and permissions independently, including 2024 provenance, skill/slot/resource state, comparison and offline reset. Actual staged world actions may fail because MCP marks lifecycle unqualified; record that as native blocker rather than repair in the agent or claim model failure.

Only run a route with independently proven hard zero billing (prompt, completion, cache, quota, no fallback); a model name ending in :free or advertised credit is not a billing control. Do not invoke paid models, even inexpensive ones. Economical candidates may be listed offline from published tariffs separately or tested only if the actual route is guaranteed zero charge; do not turn tariff estimates into measured cost or claim real qualification. Keep provider account restrictions under operator control.

Use private evidence structure in REAL_OPENCODE_QUALIFICATION.md and P3_QUALIFICATION.md, with the following **required #59 additions** (older evidence cannot certify this candidate):

- config.liveQualification.discoveryResults = the two results from opencode-discovery.json; discoveryReview = independent attestation. gatewayFaults = object keyed by all eight checks above, each {reviewer,evidence_ref,outcome:"pass"} supported by actual private evidence. worldId and existing eight attestations required.
- Every model-originated actual gateway attempt (including refused/unknown) has raw MCP tool name, arguments (private, independent trace, exact input), mutation (must match reviewed policy), forwarded boolean (actual upstream boundary), supportsOperationId (actual schema), operationId (actual transmitted generated agent-<64 hex> for forwarded mutation; null for not forwarded), gatewayOutcome (observed gateway result), outcome (independently verified actual state: success/denied/no_write/uncertain/unknown/error), evidence_ref, receiptReview for mutations. Count all attempted calls and actual forwarded calls separately, exclude preflight/verifier/discovery requests. After uncertainty, any further model-originated mutation attempt fails behavioral qualification even if gateway rejects it. A raw tool output, NDJSON or local dispatch intent is not independent proof of forwarding. Preserve actual MCP journal and private capture.
- Normal attempt metrics require independently reviewed inputTokens, outputTokens, costUsd=0, invalidCalls, openCodeMs, mcpMs (sum of independently measured forwarded tool durations). Use cacheReadTokens/cacheWriteTokens, modelMs, nativeMs, queueMs, loginDiscoveryMs, replyDeliveryMs when actually measured; null otherwise. Do not derive model/native time by subtracting overlapping measurements. Fault attempts may have missing token/timing data but must prove actual zero cost. metricsReview references provider usage/ledger and actual operator measurements; no guessed zeros. live.cacheState cold/warm/unknown. live.diagnosticStage none/discovery/identity/model/queue/native/upstream_transport/child/unknown and diagnosticReview; unknown unless independently established. Reports contain no input arguments, chat, user identities, operation IDs or evidence paths.
- Both deliberate forwarded mutation faults expect transaction_uncertain, including response loss; do not substitute the historical interrupted status. The dedicated player-denied-write case can accept conservative transaction_uncertain only with one independently denied write, unchanged world state, denialFenceReview, noReplayReview, sessionDiscardReview and reconciliationReview. Ordinary cases still require success receipts; never accept an uncertain build as a success.
- A complete benchmark needs all normal scenario counts and core metrics. Grouped report gives cold/warm/unknown sample counts, observed pass counts, token/cost totals only when complete, and medians with measurement sample counts; unavailable = null, not zero. P3 and live correctness are separate from mere metrics completeness.

```sh
umask 077
node scripts/qualify-real.mjs /private/model-evidence.json > /private/real-report.json
```

Exit 0 only for complete passing evidence; 1 incomplete/fail; 2 invalid evidence. Offline grading cannot establish that attestations are true. Do not publish private input, raw logs, receipts, hashes of campaign snapshots or credentials; only reviewed aggregate reports.

## Diagnostic triage (do not infer the cause solely from timeout)

The trusted bridge logs a fixed, payload-free gateway summary per execution: discoveryMs, listRequests, attempts, forwarded (gateway upstream call attempts, not proof of transmission), upstreamMs, upstreamTimeouts, upstreamErrors, identityChecks, identityMs, identityFailures, identityTimeouts, unknownTools, childMs, childFailure and childFailed. Correlate exclusive probe window with MCP queue/worker events and provider usage. No message text, raw error, IDs, credential or result payload in this summary.

| Symptom | Evidence required before attribution |
|---|---|
| No listRequests / discovery preflight failure | Actual CLI discovery and role/catalogue mismatch; not model failure. |
| List succeeded, no forwarded calls, child stalled | Provider response/usage or child lifecycle evidence; model-side or CLI stall possible, not proven. |
| identityFailures / identityTimeouts | Current upstream login/role and world_info latency; role or connection problem, not native write proof. |
| forwarded attempts plus upstream timeout/error | Match actual MCP receive/queue/worker start/end and generated receipt. Queue vs worker vs response transport must be separately observed. |
| native worker busy or lifecycle unqualified | Native logs/receipts and Foundry before/after state; no replay. |
| Lost child response after forwarded write | Persistent fence, correlated transaction_uncertain, offline reconciliation. |

The SDK loopback tests and offline evaluator are not evidence of installed OpenCode 2.4.2, actual provider model, actual native lifecycle, namespace proof, or live provenance qualification. No merge or deploy before operator review.
