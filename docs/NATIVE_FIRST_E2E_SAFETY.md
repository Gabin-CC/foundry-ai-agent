# Native MCP HTTP staging harness

This follows #49, not the live model qualification. Run only on an isolated
disposable world with verified backups, no other writers, and approved MCP,
Foundry, system and content SHAs. Loopback alone is not staging.

Provide E2E_STAGING=1, FOUNDRY_MCP_URL, E2E_WORLD_ID, E2E_GM_ID,
E2E_PLAYER_ID, E2E_GM_USER, E2E_GM_PASSWORD, E2E_PLAYER_USER,
E2E_PLAYER_PASSWORD via a private service-account environment. Expected core
defaults to 14.371 and MCP package version to 2.0.0; override only to match
an explicitly approved target. Package version does not prove a Git SHA.
Optional E2E_RESTART_CMD is an operator-supplied staging-only command.

The harness now fails closed before commit if preview is incomplete, checks
world/role/exact identity before writes, verifies focused discovery and
retired tools, reads persisted fixture evidence, uses private roll mode,
and stops on unknown/uncertain or failed assertions. It deliberately leaves
the fixture for independent review and offline reset of the disposable world.
No automatic delete, restore, force or write retry. A preflight is not a
server-side atomic guarantee against another writer or a world switch.
Exact source metadata, acknowledgement shapes and localization aliases need
staging verification. Concurrency probe is read-only. Real permission races,
transaction faults, model decisions, and full native/manual comparisons remain
separate acceptance scenarios. Never treat HTTP success as model qualification.
