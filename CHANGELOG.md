# Changelog

Notable changes to Foundry AI Agent are recorded here. Version 0.1.0 is the
first stable GitHub release, published on November 26, 2026.

## [Unreleased]

- Fix: after a Foundry restart the bridge no longer polls a dead socket until
  a manual service restart (`polling failed; retrying next cycle` with
  `Timeout modifyDocument` every ~33 s). It detects the lost session (socket
  disconnected, or two consecutive failed requests), logs in again with
  bounded backoff (immediately, then 1 s doubling up to 30 s; 60 s per
  attempt), rereads the chat as on startup and resumes from the saved
  per-sender checkpoints, without lost or duplicated whispers. Logs never
  include credentials. A new login into another world or assistant account
  stops the process so the service manager restarts it.

## [0.3.0] - Unreleased

- Breaking: personal player credentials and Linux Bubblewrap isolation, no GM fallback.
- Durable request journal, no automatic replay of uncertain mutations.
- Edition-aware citations, corpus revisions and complete HTML replies.
- Exact-commit CI deployment gate and updated MCP client pin.

- **The rules index now belongs to the Foundry MCP server.** Remove the
  local index, search, PDF extraction and private-library code
  (`lib/rules*.mjs`, `rules-mcp.mjs`, `rules:setup`, `rules:optimize`,
  `rules:init`, `rules-private/`, `rules-library/`) and the SRD evaluation
  scripts that targeted the removed local rules server (`eval:rules`,
  `eval:rules:live`, `eval/`). OpenCode keeps using the Foundry MCP
  `rules_search` / `rules_read_page` / `rules_list_sources` tools with the
  sender's `X-Rules-Audience`; the index is built by the MCP's
  `rules-index/` pipeline. `RULES_INDEX_PATH`, `RULES_ACCESS_FILE` and
  `RULES_SEARCH_METRICS` are no longer read by the bridge.
- The citation guard works only from Foundry MCP results: a search counts for
  the pages it listed and a page read for the page it returned
  (`{available:false}` counts for nothing). Calls without a captured result
  no longer fall back to a local recomputation.
- The player conversation reset on visibility changes now compares the
  sources and revisions that `rules_list_sources` returns to players
  instead of reading a local `access.json`.
- The citation guard now accepts exactly the pages a Foundry MCP
  `rules_search` call returned in the current turn (source/page pairs read
  from the structured tool result; excerpts are not kept). A French query
  translated by the MCP glossary (`query_en`) or a search filtered by
  `edition` is therefore recognized. Without a captured result, no page is authorized.
- Rename the combined SRD/private-book corpus from the misleading
  `.rules/srd-5.2.1.json` to `.rules/rules-index.json`. Keep legacy-path
  read compatibility and migrate the existing file with `rules:optimize`,
  without re-extracting PDFs or losing the search lookup.
- Precompute a reusable BM25 lexical lookup for large, multi-book rules
  corpora. `npm run rules:optimize` upgrades an existing index without
  re-extracting PDFs; setup creates the lookup automatically. Prefer public
  rulebooks when a GM searches all sources, bound exact-page MCP reads to
  6,000-character windows and add opt-in retrieval latency/size diagnostics.
- Separate indexed books into **rules for everyone** and **GM-only content**,
  with private PDFs hidden from players until their filenames are explicitly
  shared in `rules-private/access.json`. Filter the local MCP source list,
  searches, direct page reads and citation verification; reset player model
  context when access changes. Each OpenCode request runs standalone to avoid
  inheriting another role's MCP environment.

## [0.2.0] - November 26, 2026

### Breaking: OpenCode V2 required

- OpenCode **2.x only** (V1 and untested future majors are rejected before
  Foundry login). The isolated live rules evaluator also requires V2.
- **No V1 conversation migration**: the first V2 startup discards old OpenCode
  session references and starts fresh sessions for players. Foundry chat
  checkpoints and per-sender cursors are retained so processed whispers are
  not replayed. New V2 sessions resume normally after later restarts.

### D&D 2024 rule accuracy

- Add read-only local MCP search for the official English **SRD 5.2.1**, with
  verified source pages and links. Optional **private PDF rulebooks** can be
  indexed locally without committing or distributing commercial material.
  Remove the arbitrary 250 MB limit for private PDFs; extraction still has
  resource/time limits.
- Enforce source/page **citation provenance** against rules tools actually
  consulted for each answer. Missing or invented citations receive a cautious
  fallback; ordinary Foundry rolls remain unaffected. This is not semantic
  proof of the model's interpretation.
- Add a reproducible **13-case** offline D&D 2024 SRD benchmark with bilingual
  questions, 2014/2024 pitfalls, and separate human review of correctness.
- Add opt-in live-model collection in an isolated **SRD-only** OpenCode V2
  workspace, excluding Foundry access and private rulebooks. No provider calls
  occur during unit tests or a dry run.

### Reliability and installation

- Retry OpenCode failures/incomplete responses without advancing a player's
  Foundry chat cursor; reject error events and unexpected resumed session IDs.
- Add a read-only V2 CLI prerequisite check and improve the English/French
  installer to detect V2, optionally install the official npm package
  `@opencode/cli@^2`, and handle unattended installation explicitly. The
  installer does not silently uninstall V1 or overwrite `.env`.
- Document the breaking change, privacy boundaries and deployment checks in
  English and French.

## [0.1.0] - 2026-11-26

- English project documentation and French translation, bilingual installer,
  contribution guidelines and code of conduct.
- Modern OpenCode provider and remote MCP configuration with Node.js CI.
- Durable per-player chat checkpoints and OpenCode session continuity across
  restarts, with per-player ordered queues and configurable concurrency.
- Validated timestamp-filtered chat polling, automatic full-polling fallback
  and periodic resynchronization.
- Reproducible Foundry client dependency pinned to a GitHub commit,
  lockfile, installed-dependency checks in CI, and a read-only live Foundry
  smoke test with a release checklist.
- Non-root systemd service template with explicit account provisioning,
  writable OpenCode home and safe permission guidance.
- Updated the pinned Foundry client to the MCP server revision with
  socket-backed chat caching and verified timestamp-filtered reads.
