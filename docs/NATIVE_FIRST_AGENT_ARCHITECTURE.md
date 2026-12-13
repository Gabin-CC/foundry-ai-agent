# Native First agent architecture

User whisper -> bridge (identity, queue, request journal) -> isolated OpenCode V2
session -> role-scoped MCP tools -> native Foundry runtime -> structured result ->
event parser -> citation and access checks -> private reply delivery.

The model reasons, chooses delegated options and explains. Agent handles transport,
sessions, bounded timeouts, reply correlation and safe journal. MCP owns authorization,
validation and transaction protection; Foundry owns mechanics. No new rules engine.

P7 reviewed focused surfaces: player 22, GM/Assistant GM 41, maintenance owner 48,
shared-GM player-audience rules-only 4. Default remote legacy profile is not the
desired agent configuration; choose focused on staging with Agent 1, verify actual
listTools and server authorization. Tool discovery is not authorization. OpenCode
V2 config and CLI docs: https://opencode.ai/docs/ and https://opencode.ai/docs/cli/.
MCP discovery specification: https://modelcontextprotocol.io/specification/.
No dynamic per-domain injection, code mode or session pooling enabled. Verify the
exact installed OpenCode version before adopting a new capability. A standalone
process avoids sharing inherited MCP credentials across users; keep it until an
equivalent isolation guarantee is proven.

Use exact IDs and current per-request evidence; no speculative calls or automatic
mutating chains. Existing deterministic source pagination and reconnect remain code.
No cross-user caches, no permission caching. A generic decision protocol must use
the actual step and allowed options from Agent 4, not a duplicate choice validator.
Agent 2's eventual diagnostic schema is a dependency; P7 scoped validation is not
certification. Agent 3's new tools become usable only when advertised; Agent 6 owns
content coverage and provenance, not manual recreation by the model.

Future per-call gating requires a reviewed transport/interception boundary and
stable structured operation IDs/outcome contracts from Agent 1. Do not introduce
a proxy that weakens player credentials or sandbox, or claim post-run observation
prevents an in-run replay. No automated fallback or paid routing.
