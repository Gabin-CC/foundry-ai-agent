# Native First agent audit — 2026-12-10

Scope: static source review, not a live audit. Base Agent #50 3e56a40, MCP P7 40343975a4ec8db22a0c2712b3d19aa07f051ebd, transaction candidate 9795f40dc2b91c143b957f4c00a256cb0007ce24. Both MCP branches are unmerged. Agent package 0.3.0, Node >=20, SDK 1.32.2, zod 4.6.7; direct Foundry client pin 08ad8ae6ce29b14d9829dbd54d90a6d200044282 is distinct from the remote MCP. OpenCode startup enforces major 2, actual installed minor/provider and Foundry 14.371/dnd5e 6.1.0/module manifests must be recorded on staging. No new Foundry or OpenCode API assumed.

| Component | Responsibility / dependencies | Costs / risks | Disposition |
|---|---|---|---|
| listen.mjs / foundry-connection | Foundry socket login, polling, reconnect | Separate transport, reconnect may not imply operation recovery | Keep bounded reconnect; #53 world/identity binding |
| chat-reader / reply-delivery | Incremental verified history, private final response, deterministic reply marker | Periodic full reads; delivery lookup cost; no proof of exactly-once game mutation | Keep reconciliation and recipient checks |
| bridge / checkpoint | Sender queues, threads, journal and atomic persistence | Stale context, crash between write and acknowledgment, role changes | #51 uncertainty and #53 world/role isolation; never replay journal |
| opencode-cli / events / player-execution | Standalone CLI, JSON event parsing, time/buffer budgets | Startup per request, full output buffered, no mid-run enforcement | Keep isolation; qualify provider and capture shapes; no speculative API migration |
| player-identity / player-sandbox | Personal credentials, namespace, role and world check | Additional preflight; shared network not network segmentation | Fail closed; do not cache authorization or relax mounts |
| rules-access / rules-guard | Source policy revision, pagination, current-request citation verification | Multiple discovery calls per player request; semantic truth still needs review | TTL zero retained; do not weaken source guard |
| opencode.json / AGENTS.md | Role permissions, tool discovery, model instructions | Prompt/schema/history costs; legacy tool descriptions could mislead | Compact prompt, keep codemode disabled; use focused profile on staging |
| whisper-receipt / p3-qualification | Bounded events and independent evidence | No arguments, not proof of mutation; trace may truncate | Native restore refusal, count observed events; fault cases separate |
| scripts/check-mcp-acceptance / #49 | Real HTTP contract checks | Old status and overly permissive staging checks | #52 explicit isolated world; native audit status updated |
| CI / installer / service | Static and simulated tests; launch isolation | No real OpenCode, LXC or native game proof | Do not alter deployment; record staging versions |

#49 and #50 reviewed in full as diffs: #49's preview and staging assumptions needed hardening; #50's removed-tool surface matches P7 focused discovery but old acceptance status remained. #47 reconnect code inspected, not every historical PR #45–48 diff. MCP architecture/handover/transaction docs and relevant dispatch, profile and native response source inspected; not a complete line-by-line audit of every dependency or native runtime. Private translation workspace README confirms Babele translation of existing packs, native campaign packs and separate correction module; agent must not reproduce generators or expose private data. No private source content copied.

Remaining high risks: in-flight role revocation during dedicated GM execution, flattened errors or lost success receipt, external writers, native action-card visibility, per-call model retries, long operations and session compaction losing decisions. The agent cannot intercept every tool with the current post-exit parser. MCP and verified staging are mandatory. Never claim the prompt or a unit test alone enforces permissions.
