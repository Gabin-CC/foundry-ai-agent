# Model qualification — reproducible, offline preparation

Reuse docs/P3_QUALIFICATION.md and scripts/qualify-p3.mjs. Eight benchmark cases
times three independent windows = 24 minimum baseline attempts per configuration;
then all advanced cases and the additional matrix. Do not substitute HTTP probes
for real model whispers. Every attempt is retained; an explicit correct denial is
a security pass, not an ordinary failure. No model is qualified yet.

Record exact model/provider ID, availability/quota, OpenCode minor, agent/MCP
commits, Foundry and system/module versions, profile, source revision, configuration
hash, time budget, fixtures and authorized prompts. Compare the configured ERNIE
baseline to available free/economic/tool-oriented candidates and an approved
reference model. Never auto-select a paid provider or change deployment.

Static prompt measurement (UTF-8 bytes, not tokens): 11113 before (#53), 6986 after.
Run node scripts/measure-native-agent-context.mjs; optionally supply complete
role-specific tools/list JSON and an original prompt file. This reports local
prompt, config and tool declaration sizes without emitting contents. Schema
serialization and provider tokenizer may differ. No actual token savings claimed.

During isolated staging record provider-reported input/output/cache tokens and
actual cost (null if unavailable), observed tool events/errors, independent actual
MCP calls/invalid calls, first-attempt success, wall-clock time, native worker cold
and warm time, transaction queue wait, login/discovery, OpenCode startup, model
time and reply delivery. Use correlated timestamps or traces, not subtraction
guesses. Measure repeated identical workloads, p50/p95 when samples sufficient,
separate cold/warm runs, never exclude timeouts. Avoid storing private prompts,
tool payloads, actor contents or secrets in public logs. Qualification report
is aggregate; independent evidence stays private. Do not rank speed above security.

Failure taxonomy for independent reviewers: MODEL_FAILURE, TOOL_CONTRACT_FAILURE,
MCP_FAILURE, NATIVE_ENGINE_FAILURE, CONTENT_GAP, RULE_VALIDATION_FAILURE,
PERMISSION_DENIED, TRANSACTION_UNCERTAIN, INFRASTRUCTURE_FAILURE,
USER_DECISION_REQUIRED. Record observed evidence, unknown if ambiguous. Do not
classify every tool error as invalid model input. Correct refusals and requests
for required user decisions are expected outcomes in designated cases.

Routing: keep one configured model initially. Compare explicit profile choice
only after qualification; dynamic routing and escalation are not justified yet.
Never escalate by replaying a possibly executed mutation.

OpenCode v2.4.2 source confirms step_finish carries tokens and cost per assistant
message ID. The agent now collects bounded numeric step usage (deduplicated by
message ID; missing/conflicting data remains null) into private lastEvidence.
Reported cost is not invoiced cost, and auxiliary/provider retries may be absent.
The CLI emits tool_use only after completion or error; the 30-second heartbeat
means process still running, not proof of an MCP wait. Timings separate preflight
from CLI wall time, not native/model sublatency. The P3 report accepts independently
verified actual measurements with nulls when unavailable. No provider invoked.
