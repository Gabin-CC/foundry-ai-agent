# Foundry AI Agent v0.3.0

Release candidate — not published.

Breaking: player requests require personal MCP credentials and working Linux Bubblewrap namespaces. No unsandboxed fallback. Preserve private state and configuration; follow [PLAYER_ISOLATION.md](PLAYER_ISOLATION.md).

Durable request journal, edition-aware citation checks, revision-aware sessions, complete HTML replies and exact-commit deployment gates. Updated pinned MCP client.

Before publication, complete the [release checklist](RELEASE_CHECKLIST.md), including real host isolation, live whispers and an isolated recovery drill. Unit tests do not certify every interpretation of D&D rules or exactly-once execution.
