# Native First agent — first reliability increment

Base: agent #50 at 3e56a40ce2f049344c2b6fed676bef289a539f97; remote MCP P7 40343975a4ec8db22a0c2712b3d19aa07f051ebd, transaction candidate #178 9795f40dc2b91c143b957f4c00a256cb0007ce24.

The bridge runs OpenCode V2 CLI to completion via execFile, then parses NDJSON. This change recognizes observed #178 reconciliation diagnostics, including additional MCP content blocks and explicit uncertain outcome, independently of model prose. It overrides the private reply, drops the session and records a bounded status. Existing per-sender journal prevents rerunning a request on delivery failure. No permissions, sandbox, providers or game mechanics are changed.

**Limits:** post-run observation cannot intercept another call within that same model run. MCP quarantine remains the enforcement boundary. A response lost after successful receipt cleanup may not be detectable. No exactly-once claim, no automatic restore and no automatic new model call. Flattening of errors by the installed OpenCode V2 requires live qualification. A new user request is not automatically blocked by this bridge; MCP quarantine remains authoritative. Request structured error codes and stable correlation identifiers from integration before implementing a stronger per-call gate.

## Integration gates

- #49 harness is independent but requires explicit isolated world identity and distinct verified account/role checks; loopback alone is insufficient. It must not commit an incomplete preview or clean up uncertain mutations. Review all MCP content blocks and independently verify persisted state. Do not run current #49 against production.
- #50 corrects native instructions and 22 player / 41 GM tool names. Merge only with approved native-only remote contract; this follow-up targets #50, not main.
- #178 online restore is disabled; revise the existing P3 rollback case to verify refusal/no-write, and restore the disposable world offline separately.
- Unit tests are synthetic. CI and live staging are separate evidence; no server or model qualification performed here.
