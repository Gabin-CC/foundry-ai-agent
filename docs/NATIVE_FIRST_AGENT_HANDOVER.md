# Handover — Agent 5

No production actions, paid provider, merges or MCP/workspace changes. Draft
PRs #51 (transaction outcome), #52 (staging harness), #53 (identity/checkpoint)
are independent of any deployment. #52 is stacked on #49; #51 on #50; #53 on
#51; this qualification/prompt change on #53. Preserve original PR history.
Review #49 + #52 as a pair; coordinate #50 + #51 + #53 + qualification against
the final MCP candidate including #178. Rebase or retarget stacked PRs after
approved upstream merges; rerun CI on integrated SHA. Do not merge solely
because separate CIs pass.

Staging: verify unique disposable world, backup, runtime and module manifests,
personal credentials and assistant account; no production endpoint. Review
BRIDGE_ADOPT_LEGACY_STATE=1 migration in #53: only verified old checkpoint,
matching world/account and no pending request journal; remove flag afterwards.
Do not reset or discard pending mutation receipts. Keep Bubblewrap and role
restrictions; run namespace preflight and focused read-only acceptance, then
#52 isolated HTTP recipe, then real model qualification and fault matrix.
Record operator reconciliation and offline reset evidence; no automatic restore.

Agent 1: request stable structured uncertainty codes across all tools, operation
and request correlation, explicit partial/no-write/success, enforce quarantine
and role revocation on every mutation; consider compact typed results, bounded
pagination and tool schema descriptions. No blind retry or idempotence claim.
Agent 2: provide precise native compliance/fidelity/provenance diagnostics.
Agent 3: advertise only completed world capabilities.
Agent 4: define versioned decision/continuation contract, option IDs, scope,
stale-choice behavior and exact no-write vs committed state.
Agent 6: source identity and allowed content, translated documents, coverage
gaps. Never reconstruct missing mechanics in agent prompts.

Remaining work before integration-ready: actual combined CI and conflict review,
real OpenCode response/decision shapes, mid-run transaction protections, security
fault tests, durable structured pending-decision and operation evidence,
model-specific usage and latency data, further optimization only after measured
baseline. Static analysis and synthetic tests cannot qualify real models.

## Candidate follow-up
See NATIVE_FIRST_AGENT_CANDIDATE.md for combined commit, target MCP heads and
persistent bridge holds. See NATIVE_FIRST_AGENT_OPERATION_EVIDENCE.md for
structured private evidence and the remaining native decision/resume limitations.

Candidate live recipe: NATIVE_FIRST_AGENT_LIVE_MODEL_RECIPE.md. Use the
one-whisper runner only after explicit staging/provider authorization. The
experimental OpenCode v2.4.2 hook is not enabled; see NATIVE_FIRST_AGENT_OPENCODE_HOOKS.md.
Deployment scope is mandatory at startup; see NATIVE_FIRST_AGENT_CANDIDATE.md.
All real-model and native staging results remain NOT RUN.
