# Candidate MCP/agent compatibility

The combined candidate is the merge of #54 (including #50, #51, #53) and #52 (including #49), not a merge into main. All commits are pinned in the MCP candidate handover.

| MCP surface | Agent compatibility | Gate |
|---|---|---|
| P7 / #177 | #50 removes engine and retired tools; #49/#52 test default focused discovery | No transactional guarantees from P7 |
| #178 | #51 recognizes uncertain outcomes; #53 binds world/user/checkpoints | No automatic retry or online restore; end-to-end live evidence pending |
| #179/#181 | #54 instructions distinguish native validation, compliance, history and choices | Structured decisions can use step or decisions; never guess IDs or treat required decisions as success |
| Combined candidate | Both chains + structured operation metadata/replay warning adaptation in this candidate | Default tool counts unchanged; staged gm_native_world is excluded from agent acceptance and must not be used by conversational bridge |
| Strict catalogue | New spell acquisition is gated by server-owned reviewed catalogue | Agent reports missing evidence, no generic workaround; actual Agent 6 data not available here |

operation_id is optional in advertised schemas. A caller retaining the same ID across response loss can avoid a duplicate transmission to the mutation transport. The bridge does not yet inject a stable ID into each OpenCode call before execution; the prompt alone is not an enforcement mechanism. Model reissue with a new ID, a second process using separate storage, and external Foundry clients remain outside the guarantee. The event observer is post-execution; it cannot prevent another call already sent in the same model run. Real OpenCode tool metadata propagation and stop behavior must be qualified. No real model/server or paid provider invoked.

Keep individual credentials and sandbox boundaries. An isolated world with staged gm_native_world changes discovery for full GM only; use a separate operator client for that recipe, not the normal agent harness. No changes to original branches or production.
