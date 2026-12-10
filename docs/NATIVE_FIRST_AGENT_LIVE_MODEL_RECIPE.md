# Real model staging recipe

No run has been executed by the development agent. This tool sends one real
whisper through the pinned Foundry socket client to the configured agent.
The actual chain is sender -> Foundry chat -> bridge -> OpenCode -> MCP ->
native runtime -> Foundry -> private reply. No direct provider call or model
selection. Sending a whisper can incur provider costs; explicitly authorize
the configured model/budget first. Never run on production.

Prerequisites: approved integrated agent and MCP commits, exact installed
Foundry/dnd5e/OpenCode/module versions, unique staging world and deployment
scope, no other writers or ordinary AI traffic, verified whole-world backup,
personal test player and distinct GM/assistant identities. Use isolated
endpoint and state roots; verify namespace preflight, read-only MCP acceptance
and native HTTP E2E first. A copied world ID alone is insufficient.

Create a mode-0700 private directory outside the checkout; keep captures
0600 and never commit them. Configure P3_STAGING=1, P3_MODEL_RUN=1,
P3_PROVIDER_AUTHORIZED=1, P3_WORLD_ID, FOUNDRY_URL, FOUNDRY_MCP_URL,
BRIDGE_INSTANCE_ID, OPENCODE_MODEL, P3_GM_USER/PASSWORD and
P3_PLAYER_USER/PASSWORD via private environment. Use the same non-secret
deployment scope as the candidate service. Manifest JSON includes config
from P3_QUALIFICATION.md (actual model, commits, settings hash, timeout,
distinct identities), worldId, deploymentScope, coreVersion, caseId,
prompt, beforeHash, operatorVerifiedIsolated, operatorVerifiedBackup,
operatorVerifiedModel and operatorVerifiedExclusive (true only when verified).

Run one attempt:
  node scripts/run-live-model-probe.mjs /private/manifest.json /private/new-capture.ndjson

The launcher verifies both socket identities and current roles. It writes and
fsyncs a private intent before creating exactly one whisper with an explicit
ID. It never retries send, never deletes or restores game state. Capture path
must not exist. Loss of acknowledgement, timeout, failure or duplicate reply
is retained, not a reason to run the same action again. A new path is not a
license to replay. Resolve any bridge/MCP hold before continuing.

The last NDJSON record is only a draft probe. Add independent evidence:
all chat pages/visibility, fresh-session verification, exclusive window,
actual state before/after, semantic and permission reviews, offline reset
for writes, metrics from provider/agent/MCP logs. Do not mark the capture
complete merely because the launcher found a reply. Include all attempts
and assemble config + probes for scripts/qualify-p3.mjs. Use one fixture and
prompt set per candidate; compare at least three repeats. Multi-turn and
fault-injection cases require separate coordinated operator capture; never
simulate successful evidence by editing flags or changing statuses.

The runner does not set the actual service model, create fresh sessions,
inject faults, certify backup or automatically compute game-state hashes.
These are operator prerequisites and independent evidence. The strict P3
gate still rejects unattributed AI game cards; agree with Agent 1 on a
correlation/visibility contract before relaxing it. No provider was called
and no live recipe is certified in development.
