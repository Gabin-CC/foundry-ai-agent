# Integrated Native First agent candidate

Two-parent integration cb8a1e3b588ebcc6ad0f71f805bbbf023f389705:
#54 93f3aad4e3f3a0cb870ef8f061a7870ed66084af and #52 a5f5e2adb290421f5652299d91053e638418352e.
Both previous chains preserved; no main merge. Combined CI run 48568387916 passed.

## Persistent reconciliation hold

The bridge now retains a sender-specific hold after interrupted execution,
recognized transaction uncertainty or access change during a request. The
hold is persisted before final reply/cursor advancement and survives restart.
New whispers for that sender receive a private refusal and advance the cursor;
they are not queued for later execution. Other senders remain isolated.
This deliberately blocks even new read-only model requests for the affected
sender until review; direct authorized manual reads remain available. No
intent classifier is trusted to distinguish safe requests. It does not stop
calls already dispatched inside the same OpenCode CLI run or other clients;
MCP #178 remains the world-wide transaction authority.

Offline release: stop the agent and any active workers, reconcile the actual
world and MCP pending receipts with the operator, archive a private backup of
the checkpoint, verify the exact world/assistant/sender/request IDs and that
all request journals are resolved. Run as the service account:
node scripts/release-agent-hold.mjs STATE_FILE WORLD_ID AI_ID SENDER_ID REQUEST_ID --verified-offline
The command only removes a matching bridge hold and invalidates the thread.
No MCP receipt is cleared, no game action is replayed, no queued request
is resumed. The offline flag is an operator attestation, not a process lock
or proof that reconciliation occurred. Do not execute while the agent runs.

## Target contracts (unmerged)
MCP #177 40343975a4ec8db22a0c2712b3d19aa07f051ebd
#178 9795f40dc2b91c143b957f4c00a256cb0007ce24
#179 de911485e99fd1d15814e1a79a893d54f6163a85
#180 a2ed3adeded8978d195872583e90578e3439d99e
#181 26ed672d21b96151540c47637e6992b6397f889d
These are reviewed independent heads, not a deployed or integrated server SHA.

## Deployment scope and exact roles
A new BRIDGE_INSTANCE_ID is required at startup: unique non-secret label per
installation, including disposable clones. The checkpoint binds a hash of this
label and configured raw Foundry/MCP endpoints, in addition to world and AI
IDs. A prior unscoped checkpoint requires explicit verified adoption, no pending
journal or hold, and fresh sessions. Changing the endpoint or deployment label
cannot silently reuse a scoped file. Player home keys include the deployment
scope; use separate roots and state paths for clones. The offline hold release
also requires --scope=CHECKPOINT_SCOPE for a scoped file. Never copy a scoped
checkpoint to a clone. Keep separate GM OpenCode data/config roots or service
accounts for separate installations. These are local configuration safeguards,
not proof of remote instance uniqueness: indistinguishable clones at the same
endpoints with reused labels require operator isolation or Agent 1 server-issued
instance identity. Exact personal role is checked at preflight as well as world
and account; in-flight revocation remains a server enforcement issue.
