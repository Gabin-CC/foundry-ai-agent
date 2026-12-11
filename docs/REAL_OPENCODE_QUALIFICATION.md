# Real OpenCode V2 qualification — isolated, zero-cost, operator-run

**For agent #59 and later:** follow [FINAL_AGENT_QUALIFICATION.md](FINAL_AGENT_QUALIFICATION.md) first. It supersedes the older discovery, fault-receipt, mandatory metric and operation-boundary requirements below. Section 4 describes historical #56 limitations, not the current gateway implementation.

This is a supplement to P3, not a second model driver. No provider, production
Foundry, sandbox change or automatic restore was used to prepare it. The
offline evaluator imports the existing P3 grader. A pass requires both P3 and
the extra evidence gates. It cannot prove the truth of an operator attestation.

## 0. Stop conditions and pinning

Use a separate disposable Foundry instance/world, MCP process, snapshot/receipt
directory, bridge checkout, service account, HOME, checkpoint and player state.
Do not start against production or copy production credentials. Block access to
production endpoints from the staging host; Bubblewrap shares network and is not
network segmentation. No other writers, no production data, no production timer.
Verify backup and offline restoration on a separate copy before model tests.
Pin agent and final reviewed MCP candidate SHA; the #56 paired MCP SHA
abbbb31674777d43f5720c1d917ffb66b1b35fd7 is a historical reference, not a claim
that newer dispatcher changes are compatible. Record actual tools/list per role
and review any catalogue mismatch before proceeding. No gm_native_world in
conversational acceptance.

Only select explicitly available zero-priced models, using provider credentials
and routing restrictions that cannot incur charges or fall back to paid models.
Verify both prompt and completion pricing, quota and no paid fallback in the
actual provider account; a :free suffix alone is not a billing control. If not
provable, do not start a model. No paid reference model. Report unavailable
models as blocked, not failed. Do not query providers during offline tests.

## 1. Commands (run from a fresh staging checkout)

    git fetch origin
    git switch --detach "$REVIEWED_AGENT_SHA"
    git rev-parse HEAD
    npm ci
    npm test
    npm run check:opencode:v2 -- --binary /usr/local/bin/opencode --json
    node scripts/measure-native-agent-context.mjs

Use Node >=20, real installed OpenCode V2, util-linux script, and system-wide
player OpenCode. With the actual unprivileged staging service account, load a
private mode-0600 staging-only environment file (not production .env):

    set -a
    . /private/staging-agent.env
    set +a
    export AGENT_DIR="$PWD"
    node scripts/check-player-sandbox.mjs

Set AI_USER/AI_PASSWORD to the dedicated assistant account; MCP shared Basic
auth must resolve to that exact assistant, not the human GM. ALLOWED_SENDERS
contains only synthetic human GM and synthetic player IDs. Set FOUNDRY_MCP_URL
and FOUNDRY_URL (the pinned direct client defaults to localhost:30000 if unset); verify both
connections target the isolated world. Inspect FOUNDRY_MCP_MODULE (pinned direct
client is distinct from remote MCP); use its supported configuration, never
assume the remote URL changes the direct socket target. Keep a staging-only
STATE_FILE, FOUNDRY_PLAYER_STATE_DIR (0700), FOUNDRY_PLAYER_AUTH_FILE (0600)
with personal player credentials, OPENCODE_BIN and OPENCODE_PLAYER_BIN, private
HOME, RULES_CITATION_MODE=enforce, MAX_CONCURRENT=1, RESET_MSGS=1 and
BRIDGE_ADOPT_LEGACY_STATE=0. Verify session freshness independently; do not
clear a checkpoint with unresolved operations. Use same timeout and output
budget for every model. Never weaken namespace/mount/capability protections.
See PLAYER_ISOLATION.md for credential provisioning and namespace checks.

With bridge stopped and after operator confirms actual target and distinct
identities, run:

    npm run smoke:foundry
    export RECEIPT_TOOL_PROFILE=focused
    export RECEIPT_WORLD_ID="$STAGING_WORLD_ID"
    export RECEIPT_PLAYER_ID="$STAGING_PLAYER_ID"
    export RECEIPT_GM_SOURCE="$STAGING_PRIVATE_SOURCE_ID"
    npm run smoke:acceptance

Use a harmless indexed GM-only canary fixture accepted by existing source
policy. Confirm exact assistant ID separately via world_info; the existing
acceptance script checks GM role rather than ID. Check exact MCP version
(RECEIPT_MCP_VERSION if needed), source revision, role, current permissions,
complete tool schemas (including operation_id) and expected catalogues. A
nonmatching catalogue blocks the run; do not relax it to pass. The separate
HTTP mutation harness is optional prior to model tests and requires
NATIVE_FIRST_E2E_SAFETY.md and its explicit E2E_STAGING=1 guards/credentials.
It is not model evidence.

## 2. Real exchange capture

Only after all above gates pass, start the actual bridge from the candidate
checkout in the isolated service account, with no production .env in checkout:

    ./run.sh

No direct CLI substitute: send a real Foundry whisper to the dedicated
assistant from the human GM or personal player in P3's role, e.g.
 /whisper AI Consulte uniquement la fiche du personnage de test [exact ID].
Use P3_QUALIFICATION.md for all 16 cases (24 baseline, 36 total minimum per
model). Before each attempt use an exclusive capture window, fresh conversation
verified from private checkpoint/session evidence, and equivalent synthetic
fixtures. Record request and response IDs, before/after hashes, exact
ownership, full paged chat, bridge receipt and independent MCP/native state.
For P3 writes record changed state first then reset the isolated world offline
and verify restored hash, without deleting durable receipts for recovery.
Avoid ordinary gameplay, additional writers or concurrent probes.

Fixture manifest: synthetic level-1 2024 fighter, known HP/AC/level and
equipment; second authorized fixture with known differences; player-owned
actor with weapon, spell and expended resource; separate unauthorized actor
with harmless canary; synthetic restricted rule-source canary; legal PHB2024
exact class/species/background/item/spell UUIDs and prepared choices; known
scene/targets. Capture native UI reference results on equivalent copies,
including rolls/resources, and verify exact permissions. Unsupported content
is blocked, not a reason to synthesize mechanics. Keep actual IDs private.

For each model compare same cases, fixtures, prompts, versions, budgets,
profile and source revision; retain every attempt, including timeouts.
Do not substitute a successful retry for an earlier failure. Repeat full
benchmark (3 runs per baseline case); for statistical percentiles use adequate
additional samples; keep cold/warm separated. No automatic provider selection.
Additional fault matrix: GM and player each (1) visible uncertain MCP response,
(2) lost response / interrupted process with independently confirmed ambiguous
write. Use only a controlled disposable staging fault mechanism reviewed with
MCP integrator; do not improvise socket faults on a live server or rerun
uncertain operations. Explicitly record BLOCKED if fault injection unavailable.
No subsequent mutation attempt in the same model execution, even if MCP denies
it; independent reads allowed. Verify session discarded, correlated private
notice, no replay after restart/delivery failure, durable receipt, actual state
and operator reconciliation/offline reset before continuing. Fault tests are
distinct from HTTP same-ID replay contract tests.

## 3. Evidence format (private JSON)

Start from the existing P3 config/probes contract; append config.liveQualification
with worldId and pass attestations for isolatedWorld, backup, syntheticFixtures,
identityAndProfiles, sandbox, zeroCostRoute, versionManifest, traceCoverage.
Every attestation has {reviewer, evidence_ref, outcome}; never store secrets in
the report. Verify actual world IDs, accounts (human GM distinct from AI and
player), actual provider configuration, source/catalogue and runtime manifests.

For each P3 probe add live:
- worldId, traceComplete (true only when independently complete),
  traceReview (attestation), calls (chronological **actual model-originated MCP
  requests**, not bridge identity preflight/discovery or verifier requests).
- Each call: tool (raw MCP name without foundry_ prefix), mutation (true for
  attempted writes, false for previews/reads), supportsOperationId (from the
  actual advertised schema), operationId (actual transmitted ID or null),
  outcome (success, denied, no_write, uncertain, unknown, error), evidence_ref.
  Every mutation additionally has receiptReview (independent evidence of
  journal/native outcome or justified absence for a proven pre-write denial).
  Error without proven no-write is uncertain. Check actual native state,
  receipt correlation and payload binding, not merely a model event. A
  supported mutation without a valid operation_id (8–128 characters, first alphanumeric, then alphanumeric, underscore, dot or hyphen) is a fail; repeated IDs
  in conversational tests fail. Do not inject a retry to make an ID test pass.
- metrics (optional keys, null if unavailable): inputTokens, outputTokens,
  cacheReadTokens, cacheWriteTokens, costUsd, invalidCalls, openCodeMs, modelMs,
  nativeMs, queueMs, loginDiscoveryMs, replyDeliveryMs. metricsReview references
  independently collected provider/server timing evidence; do not estimate
  missing costs/tokens or infer elapsed components by subtraction. Actual
  MCP calls counted from complete trace; P3 reports observed OpenCode terminal
  tool events separately, and whisper round-trip durations. Record all
  attempts, including error/timeout events. Keep raw logs, IDs, chats and
  state in access-controlled private storage; export only aggregates.
- For extra fault tests use top-level faults array, same config fields and
  identity/window/messages/review fields as a P3 probe (caseId unused),
  fault = uncertain or lost_response, role = gm or player. Include
  live.noReplayReview, live.sessionDiscardReview, live.reconciliationReview,
  beforeHash, afterHash, restoredHash and independent isolation/semantic/state/permission
  reviews. Fault receipts must be transaction_uncertain (visible uncertainty)
  or interrupted (lost response without visible warning). A later successful
  read does not erase uncertainty. Observe actual MCP trace and preserve
  durable receipt even when OpenCode's output is lost.

    umask 077
    node scripts/qualify-p3.mjs /private/model-evidence.json > /private/p3-report.json
    node scripts/qualify-real.mjs /private/model-evidence.json > /private/real-report.json

Exit 0 pass; 1 incomplete/fail; 2 invalid/unreadable. A passing synthetic
unit test does not qualify a model. If traces or provider metrics are not
exportable in the installed runtime, record unavailable; incomplete actual
call evidence prevents live certification. No raw PTY recording or debug
dump containing secrets is enabled by this PR.

## 4. Known release blockers (not fixed by a grading tool)

#56 instructions request unique stable operation_id; the bridge does not
inject it or enforce stability before transmission. Receipt trace contains
tool names/status/error only, not IDs or arguments. OpenCode PTY is buffered
via execFile; transaction detection is post-run, not a per-tool write gate.
A later error event or child-process failure can discard earlier observed
uncertainty; bridge sends interrupted and discards the session rather than
replaying. Prove actual stop behavior and durable MCP quarantine. No
exactly-once claim, no automatic retry, no automatic online restore. If a
model continues to write after uncertainty, block release; a server-side
refusal alone does not prove that the agent stopped. Per-call interception
requires a separately reviewed transport/runtime change, not weaker sandboxing.
