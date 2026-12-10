# OpenCode V2 interception and context experiment

Upstream documentation (checked 2026-12-10):
https://opencode.ai/docs/build/plugins/effect/
https://opencode.ai/docs/build/plugins/server/
Exact upstream v2.4.2 types read: https://github.com/anomalyco/opencode/blob/v2.4.2/packages/plugin/src/effect/tool.ts and packages/schema/src/tool.ts.
The typed execute.before hook can fail with Tool.Error before execution.
execute.after receives sessionID, id, tool, input and either result or error;
Tool.Result carries output, content and metadata. The context hook can remove
tools from the outgoing model request; compaction and retry hooks exist.
These facts do not prove the actual installed GM/player OpenCode version or
that all MCP events/metadata are propagated by this host.

A prototype lives in experimental/opencode-native-guard, NOT auto-loaded or
configured. The pure policy and tests use the exact reviewed event shape.
It permits at most one potential mutation in flight in its standalone process,
rejects duplicate identical known committed input within that run, allows
known native no-write decision rounds with new choices, and latches on unknown
or uncertain result. Once held, only explicitly classified reads proceed.
Unknown Foundry tools default to possible mutation; unrecognized world/CRUD
acknowledgements intentionally hold, pending Agent 1 contract review. This
conservative policy can block legitimate repeated identical attacks in a
single turn; such operations require explicit separate requests after
verification. It cannot revoke an already sent call or protect another
process. Do not treat Tool.Error as a generic authorization mechanism.
No Code Mode, permission changes, sandbox changes or auto fallback.

Before enabling even in staging:
1. Confirm exact installed GM/player binary and pin plugin SDK v2.4.2 types;
   verify host loads the local plugin, hook registration, no tool event gaps,
   no nested Code Mode, and actual before/after/cancellation/error semantics.
2. Use a disposable no-cost mock MCP endpoint to verify rejection before
   network dispatch, two simultaneous mutations, repeated identical arguments,
   explicit no-write decisions, timeout, lost response, metadata propagation,
   process kill and restart. Use a real model only if authorized.
3. Validate Bubblewrap with only the exact immutable plugin files mounted,
   never a GM home or whole workspace; no mount/config change is made here.
4. Verify bridge persistent hold on plugin error/metadata and #178 quarantine
   independently. An effect hook's local memory is not durable; a process
   interruption remains uncertain, and the bridge/MCP evidence must survive.
5. Review exact successful/refused/unknown acknowledgement classifications
   with Agent 1 and Agent 4; qualify legitimate compound workflows.
Do not enable the experiment in the normal profile until these tests pass.
The project currently only uses after-exit CLI observation plus persistent
per-sender holds. No claim of per-call enforcement in the deployed agent.

For optimization, the real context hook supports per-request tool filtering
and compaction, but pruning is not authorization. Test exact advertised focused
profiles, count declared schema bytes separately, preserve native decision
and compliance data, use provider-reported usage. Do not inject a synthetic
history or cache permission-sensitive results. Keep standalone isolation.
