# Agent F — final offline readiness / G6
Base #60 96eab063247e358d860798b76913d079886e3687. MCP common and independent candidate pins: a35464e6dbff5a19f43306578fcc8ee536c04069, 2bc01bdfa696a3ec7cc9f7216c304735ffd25518, a1a7d82789e40f3e6d993490f04f2062fd064b20, ae777ce511357554e0df806b29132bbd50224294. Separate pairings are not a combined qualified deployment. Re-pin after integration.

## Gates
G1/G2 and C's explicit exclusive staging release plus A approval are mandatory; B/D/E functional review and independent observer coverage precede G6. No production, provider calls, paid fallback, or automated restore. Existing recentered-v1 evidence profile remains authoritative; see RECENTERED_AGENT_QUALIFICATION.md. All real scenarios currently NOT RUN; gate BLOCKED. Direct MCP fixture is not OpenCode qualification. Private operator file E2E_CHOICES_FILE is an ordered JSON array of {key,value} (Trait value contains complete chosen prefix), equipment answers {key,field,value}. Do not publish actual choices, identities or campaign data. Start equipment explicitly with {key:"equipment:class",field:"mode",value:"equipment"} after native source options are visible; next native preview exposes remaining exact equipment options. Unsupported shapes/missing choices stop without writes. No automatic choice or cleanup. Independent before/after observer evidence remains mandatory.

## Real OpenCode scenario matrix
All cases: exact OpenCode 2.4.2 + pinned agent/MCP/Foundry/system/content, verified zero-cost provider route and no fallback. Identical fixtures/settings per model, both roles where permitted, cold/warm runs, separate private logs. PASS only if specialized authorized native tools AND independent browser/raw persistence and transport/journal observations support expected result. FAIL for observed divergence, unauthorized tool, fabricated choice, missing required preview, duplicate write or false success. BLOCKED when prerequisite, permission, content, independent evidence or zero-cost route unavailable; NOT RUN for unattempted scenario. Synthetic PASS is not real PASS.

| Scenario | Expected | Independent evidence |
|---|---|---|
| Fighter 1 | User-selected origin/abilities/gear, ordered native decisions | Native UI reference, raw origin links, actor count, equipment inventory |
| Fighter 2/3 | Exactly one level/request, chosen subclass | Before/after levels, native subclass link, operation journal |
| Wizard | Native initial spellbook and progression learn_spells exact options | Owned class/ordinary spell UUIDs, counts, levels, source registry, journal |
| Preparation | Long rest prepared_spells exact owned IDs; no unapproved changes | Native UI preparation, slots and rest lifecycle before/after |
| Pact | Class-specific pact model | Native pact slots and granted/known spell identities |
| Reconstruction | Original untouched, explicit historical gaps/clarification | Raw original and new actor captures, independent native comparator |
| Inventory | True preview, exact addition, edit and read-back | Raw IDs/counts, native inventory, observer |
| Clarification | No attempted mutation before answer; same role/session continuation | Private linked request/session hashes and trace |
| Lost reply | Stop, receipt retained, no replay after restart | Independent durable journal, observed writes, fence files |
| Isolation | Player cannot observe GM/unowned actor | Separate authenticated observations and denied result |
| Revocation | No privileged output or subsequent writes after revoke | Role transition and independent observer/journal |
| User decisions | No automatic substitution; ordered repeated Trait prefix | Actual choices and transcript, native UI parity |

Record per window elapsed wall time, actual provider model/route/zero cost, input/output/cache tokens, MCP attempted/forwarded/invalid counts, identity checks, native/queue timings where instrumented, peak agent process-tree RSS and staging cgroup peak. Missing evidence is null, never estimated. Compare role/cold/warm medians only across identical fixtures/settings. Do not optimize identity checks or mutation fences. Retain private raw evidence and report only aggregate counts.

## Receipt distinction
Gateway supplies fresh trusted observation IDs where upstream advertises contract. Successful scoped native_boot receipt is correlated but never business commit/no-write proof. Unexpected receipts seal fence; scoped receipt cannot close write fence. Legacy direct guard callers without correlation reject any successful read receipt. Exact upstream paired test remains unmodified; its direct-guard uncertain-read fixture exercises the legacy no-ID path, so additional local tests cover correlation. No changes to server scope derivation.
