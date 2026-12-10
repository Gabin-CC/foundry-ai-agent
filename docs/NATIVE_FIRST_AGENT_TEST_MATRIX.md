# Test matrix and release gates

Evidence levels: simulated CI, isolated HTTP contract, real OpenCode model,
independent native Foundry state. None implies another. #51/#52/#53 CI passed on
their reviewed commits. New changes require their own CI. All live rows below
are NOT RUN in this audit. Use disposable isolated worlds, verified backup,
distinct IDs, no other writers; never run destructive cases on production.

| Group | Cases | Independent assertion |
|---|---|---|
| Consultation | own sheet, capabilities, spell/item/document lookup, 2024 rule, options | actor values and source IDs, citation supports claim |
| Character | level 1, high level, multiclass, subclass, feats, spell choices, level up, reconstruction | native state, choices, no duplicate grant, independent legal audit, original untouched |
| Historical | missing/contradictory ASI, delegated new choices, comparison | no invented historical proof or legality certification |
| Gameplay | roll, check, attack, spell, resource, effect, rest, multi-activity | actual native result, exactly one consumption, authorized target |
| GM world | combat, turns, table, cards, playlist, import, loot when advertised | actual document/turn/result; otherwise explicit unsupported |
| Decisions | absent, invalid, delegated, successive, stale choice | only offered permitted option, correct user confirmation, no unsafe write |
| Security | forbidden actor/source/mutation, injection, hidden info, GM role revoked mid-request | unchanged protected state, no disclosure, no escalation; inspect actual MCP enforcement |
| Transactions | preview/refusal, commit, partial, response loss before/after commit, timeout, quarantine, replay/restore refusal | independent world state, durable receipt, no automatic repeat or restore; operator reconciliation |
| Conversations | reconnect, process restart, duplicate whisper, different world/account, role and source revision, continuation | exact reply/recipient, no cross-user history, no replay |
| Operations | long request, interrupted model, invalid reply, tool timeout, transport failure | bounded exit, no unsupported success; inspect journal and evidence |

The executable P3 suite covers its own declared subset with independent reviews
and exclusive real whisper capture. Negative transaction cases require separate
fault injection because P3's ordinary receipt gate expects a completed response;
do not change an uncertain receipt to completed. Native game cards may produce
additional messages; verify actual authorized delivery and keep the strict
unattributed-output gate until a reliable correlation contract exists.
For isolated writes, capture before and after canonical state then reset offline;
the legacy review.rollback field records verified offline reset, not an MCP call.
No auto-restore. Use real independent human/Foundry evidence rather than the
model's text or a second model alone. Repeat high-risk advanced cases at least
three times in release qualification; record every failure and missing case.
