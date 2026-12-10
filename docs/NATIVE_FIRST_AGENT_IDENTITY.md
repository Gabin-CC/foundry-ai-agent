# World and identity boundaries

The raw listener and remote MCP are separate connections. A copied user ID on
another world is not sufficient. Every production request now verifies the
MCP account/role/world before starting OpenCode. GM MCP credentials must identify
the dedicated listener account (existing documented configuration). Player home
keys include the world ID; no mounts or permissions were relaxed. Exact role
changes (including GM to Assistant GM) invalidate the OpenCode thread. The
listener ignores its own messages, including private native game cards.

## Checkpoint migration (operator action)

New files are bound to world and assistant ID. Existing unbound files cannot
be attributed safely by code. Before starting a candidate, stop the old bridge,
back up its checkpoint and independently verify the old world and assistant ID.
Resolve any unfinished request journal using real Foundry evidence; do not
delete uncertain receipts or replay requests. Only after verifying provenance
and that no request journal remains, set BRIDGE_ADOPT_LEGACY_STATE=1 for one
startup. The bridge preserves cursors, clears old session references and binds
the file; remove the flag afterwards. A bound file with a different identity
always fails, even with adoption enabled. For unrelated worlds use a separate
new checkpoint and separate player state directory.

## Limits

This is not a distributed lease or per-call role assertion. Copied worlds with
the same world and user IDs cannot be distinguished by those IDs alone; isolate
endpoints/state and assign unique staging world IDs. MCP still enforces current
personal permissions. GM requests use the dedicated assistant account; a
sender's role can change during model execution, and the bridge cannot revoke
an already dispatched tool in the CLI. Result publication rechecks role and
player corpus revision, not atomic write authorization. A trusted per-call
sender delegation contract with the MCP is needed for stronger guarantees.
The extra identity check costs one read-only round trip per GM request; measure
before attempting to cache it. No provider, production or sandbox change.
