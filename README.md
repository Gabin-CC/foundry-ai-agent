# Foundry AI Agent

[Français](README.fr.md) · English

An **AI assistant for Foundry VTT** that listens for private chat messages
(whispers) sent to a dedicated account, passes each request to
[OpenCode](https://opencode.ai/) and its [Model Context Protocol (MCP)](https://modelcontextprotocol.io/)
tools, and replies privately in Foundry's HTML chat format.

> **Breaking change — OpenCode V2 only.** OpenCode 1.x is unsupported. Old V1
> conversation sessions are abandoned (no migration), while Foundry chat
> checkpoints are preserved. See [OpenCode V2 setup](docs/OPENCODE_V2.md).

The bridge is designed for a **trusted group of players and Game Masters**.
Player requests require personal MCP credentials and a separate Linux
bubblewrap runtime. GM requests use the dedicated assistant account. See
[the player isolation runbook](docs/PLAYER_ISOLATION.md) before deployment.

![Example exchange with the AI agent in Foundry](assets/agent-demo.png)

Use a fresh preview for every loot change. The bridge checks the MCP preview capability and refuses writes after an uncertain outcome. See [the receipt and delivery contract](docs/SESSION_MUTATION_GUARD.md).

## Features

- Polls Foundry chat for new whispers to the assistant account.
- Sends HTML-formatted private replies.
- Keeps separate OpenCode sessions for each sender, resetting them after
  24 hours of inactivity or 1,000 messages by default.
- Saves a local message checkpoint and conversation session IDs so that new
  messages can be resumed after a bridge restart.
- Logs in to Foundry again after a Foundry restart or a lost connection, with
  bounded backoff, then resumes from those checkpoints without a service restart.
- Processes each player's requests in order, while allowing up to three
  players to be served concurrently by default. Incoming whispers continue
  to be discovered while the model is working.
- Automatically checks whether Foundry supports timestamp-filtered chat
  queries, uses smaller incremental reads when verified, and falls back to
  full reads when unsupported.
- Includes a read-only connection smoke test for the real Foundry server,
  separate from the unit tests.
- Includes the sender's Foundry role in each request.
- Uses Foundry MCP tools to retrieve data, roll dice, and interact with the world.
- Uses the shared Foundry MCP's read-only D&D rules tools (SRD 5.2.1 and the
  books indexed on the MCP server) with verifiable citations, and checks every
  cited page against the lookups of that reply. The agent can explain those
  rules in French.
- Offers an English/French interactive installer; the runtime can answer in
  the language of the player, with French as the default.

## Architecture

```text
Foundry whispers -> listen.mjs -> OpenCode -> Foundry MCP
       ^                                   |-- game/compendium search
       +--------- private HTML reply ------|-- rules_search / rules_read_page
```

| File | Purpose |
| --- | --- |
| `listen.mjs` | Foundry chat polling, per-sender sessions, OpenCode bridge |
| `opencode.json` | Model and remote Foundry MCP configuration |
| `lib/rules-guard.mjs` | Citation guard over the Foundry MCP rules tool results |
| `lib/foundry-connection.mjs` | New Foundry login after a restart or lost connection |
| `AGENTS.md` | Instructions for the in-game AI assistant |
| `install.sh` | Interactive English/French installation |
| `run.sh` | Load `.env` and start the bridge |
| `scripts/smoke-test.sh` | Read-only Foundry connection check |
| `foundry-ai-agent.service` | Example systemd service |

## Requirements

- Node.js **20 or later**, npm and Git (npm installs the pinned Foundry client
  source directly from GitHub; it is not published as an npm package).
- [OpenCode V2.x](https://opencode.ai/docs/) installed and accessible from
  `PATH`. V1.x is rejected at startup.
- A running Foundry VTT server and a reachable Foundry MCP endpoint (for
  example, `foundry-vtt-mcp-server`).
- A dedicated Foundry account for the assistant (typically Assistant GM).
- An API key for an OpenCode-compatible model provider, such as OpenRouter.
- On Linux, `script` from util-linux is used by the current bridge to run
  OpenCode inside a pseudo-terminal.
- For rules lookup: a Foundry MCP server with a configured rules index
  (`foundry-vtt-mcp-server`); nothing is indexed locally.

## Installation

```bash
git clone https://github.com/Gabin-CC/foundry-ai-agent.git
cd foundry-ai-agent
./install.sh
```

The installer checks that **OpenCode V2** is present. If missing or still V1,
it offers to install the official npm package **`@opencode/cli@^2`** globally
when running interactively. It never removes the old `opencode-ai` package
automatically. For unattended setups, choose explicitly:

```bash
./install.sh --lang en --non-interactive --install-opencode
```

Global npm installation may require elevated package-manager permissions and
can conflict with an existing V1 binary; resolve those conflicts manually.
You can instead install V2 yourself via the
[official OpenCode CLI instructions](https://opencode.ai/docs/). To configure
a separate binary, use `--opencode-bin PATH` during installation and set
`OPENCODE_BIN` in `.env`. To defer the check (for an offline/bootstrap setup),
pass `--skip-opencode`; the bridge still refuses to start without V2.

Then verify the binary available to the service account:

```bash
npm run check:opencode:v2
```

The check is read-only. An OpenCode V1 executable cannot run this release.
[V2-only setup and deployment notes](docs/OPENCODE_V2.md).

The installer detects your system language and offers **English** or
**Français** when running interactively. You can also choose explicitly:

```bash
./install.sh --lang en
./install.sh --lang fr
./install.sh --lang fr --non-interactive
```

It checks Node.js, installs npm dependencies from the committed lockfile, and creates `.env` from
`.env.example` if the file does not already exist. An existing `.env` is
never overwritten. Use `--skip-deps` if dependencies are already installed.

Alternatively, install manually:

```bash
npm ci
cp .env.example .env
```

Then edit `.env` and configure at least:

- `AI_PASSWORD`: dedicated Foundry account password.
- `OPENROUTER_API_KEY`: provider API key (or the corresponding credentials
  for your chosen provider).
- `FOUNDRY_MCP_URL`: endpoint for the MCP server.
- `FOUNDRY_MCP_AUTH_B64`: Base64 of the MCP account's `username:password`.
- `FOUNDRY_MCP_MODULE`: `foundry-vtt-mcp-server/src/foundry.mjs` (installed
  from a pinned GitHub commit), or an absolute path to the local client module.
  The old package-only value is accepted for existing installations.

For example, generate a Basic authentication value with:

```bash
printf 'AI:your-password' | base64
```

## Running

Start manually:

```bash
./run.sh
```

Or use the example systemd service. It intentionally runs as an unprivileged
`foundry-agent` system account, rather than root. If you installed the agent
under `/opt/foundry-ai-agent`, create that account and give it access to
the existing credentials and checkpoint state:

```bash
sudo groupadd --system foundry-agent
sudo useradd --system --gid foundry-agent --home-dir /var/lib/foundry-agent --create-home --shell /usr/sbin/nologin foundry-agent
sudo install -d -m 700 -o foundry-agent -g foundry-agent /opt/foundry-ai-agent/.state
sudo chown foundry-agent:foundry-agent /opt/foundry-ai-agent/.env
sudo chown -R foundry-agent:foundry-agent /opt/foundry-ai-agent/.state
sudo chmod 600 /opt/foundry-ai-agent/.env
sudo install -m 644 foundry-ai-agent.service /etc/systemd/system/foundry-ai-agent.service
sudo systemctl daemon-reload
sudo systemctl enable --now foundry-ai-agent
journalctl -u foundry-ai-agent -f
```

These account creation commands are one-time setup; skip them if the account
already exists. Check that OpenCode is installed in the service's `PATH`
(or set an absolute `OPENCODE_BIN` in `.env`), and that the account can write
to `/var/lib/foundry-agent`. Adapt the paths if your checkout is elsewhere.
Existing deployments using a root-based unit should **not** replace their
service file without first creating the user and fixing the permissions;
merging this repository change alone does not change a running service.
Old OpenCode V1 conversations are not retained by this version, regardless of
the previous account's `HOME`. Do not move or import V1 session data. Preserve
`.state/` instead: it keeps Foundry chat cursors and prevents replaying old
whispers. New conversations use OpenCode V2 under the service account.

In Foundry, whisper to your dedicated assistant account:

```text
/whisper AI Bonjour, peux-tu lancer un jet de perception ?
```

The assistant replies in a private chat message.

## Grounded D&D 2024 rules

The example `AGENTS.md` is configured for **D&D 2024, no house rules**. It
instructs OpenCode to search the rules corpus of the **Foundry MCP server** for
every rules question and to cite the actual source and page. Players can ask in
French; the MCP converts French names to English with the installed
translations and the assistant explains the sourced rule in French.
`foundry_rules_list_sources`, `foundry_rules_search` and
`foundry_rules_read_page` are read-only. Use `foundry_search_compendium` to find
game items, classes and spells, and `foundry_search_text` for world documents;
neither is a substitute for a cited rules passage.

**The rules index belongs to the Foundry MCP server.** This project no longer
builds, stores or searches a local index: the official SRD 5.2.1, the indexed
books and adventures, their edition (2014/2024) and the access policy (rules
for everyone vs GM-only content) are configured on the MCP service
(`RULES_INDEX_PATH`, `RULES_ACCESS_FILE`, `RULES_EDITIONS_FILE`). See the
[foundry-vtt-mcp-server](https://github.com/Gabin-CC/foundry-vtt-mcp-server)
documentation and its `rules-index/` build pipeline. A search returns 4 short
excerpts by default (at most 8) and a page read at most 6,000 characters at a
time; the full corpus never enters the model's prompt.

### Keep campaign spoilers GM-only

The MCP serves two categories: **rules for everyone** and **GM content**
(adventures, campaign plots). It filters source lists, search results and page
reads using the Foundry-authenticated role. The bridge verifies a player's personal MCP identity, selects the player profile,
and launches OpenCode in a separate filesystem/PID namespace. The player child
never receives GM credentials, GM session files or the bridge's project tree.
The rules audience can only reduce the authenticated user's rights. The bridge
checks the sender's current role and rules source revision before and after each
request; a changed role or visible-source list resets the conversation. See the
[deployment runbook](docs/PLAYER_ISOLATION.md) for limitations.

**Privacy:** relevant excerpts of the consulted books are sent to the
configured AI model provider by OpenCode. Index only books whose license and
your privacy requirements allow that use.

### Citation guard

The assistant cites, for example, *SRD 5.2.1 (EN), PDF p. 15* with the official
PDF link, `book-xphb.json, p. 78` or `adventure-cos.json, section 3` for
5etools sources, or *Players_Handbook_2024.pdf, PDF p. 87* for a PDF. Before
whispering, the bridge **checks every cited source and page against the Foundry
MCP rules calls of that specific reply**: a `foundry_rules_search` counts only
for the pages its structured result listed (`results[].source_id` / `page`),
and a `foundry_rules_read_page` only for the page it actually returned
(`{available:false}` counts for nothing). French queries translated by the MCP
(`query_en`) and `edition`-filtered searches are therefore recognized exactly;
excerpts are not retained. Because the MCP calls are role-scoped, a GM-only
page can never become evidence for a player. An explicit rules question
answered without a citation, or with an unverified, invented or malformed one
(an SRD other than 5.2.1, a fabricated PDF URL), receives a cautious fallback
whisper instead. Ordinary gameplay requests and rolls are not affected.

This is a **citation provenance check**, not a proof that the model interpreted
the passage correctly. Rule-question detection uses deliberately conservative
wording patterns and cannot catch every implicit rules discussion. Review
important rulings against the cited page. To temporarily restore the earlier
prompt-only behavior, set `RULES_CITATION_MODE=off` in `.env` and restart.

> **Why `codemode: false` on the Foundry MCP.** With code mode enabled, the
> model tends to call `rules_search` inside an `execute` code block
> (`tools.foundry.rules_search(...)`). The citation guard only sees **direct**
> tool calls (`foundry_rules_search` / `foundry_rules_read_page`), so a lookup
> hidden in code mode is invisible and a valid citation is wrongly rejected as
> `unretrieved-citation`. Setting `codemode: false` on the Foundry MCP server in
> `opencode.json` forces direct tool calls that the guard can verify.

**Scope:** SRD 5.2.1 contains only part of the 2024 rules. This project does
not ship, download or index any book.

Attribution required for the source material:

> This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

## Verification before release

Run the unit suite after installation:

```bash
npm test
```

With `.env` configured and Foundry running, **stop the bridge service first**
so the smoke test does not compete for the same assistant login. Check the real Foundry login and
read access **without posting any message, starting OpenCode, or modifying
game data**:

```bash
npm run smoke:foundry
```

The smoke test logs in as `AI_USER`, reads `User` and `ChatMessage`, reports
only the number of records, then closes the session. It does not test model
authentication, the MCP endpoint, or the end-to-end whisper path. To verify
those, start `./run.sh` and send an actual whisper from Foundry, then confirm
an HTML reply, per-player session reuse and that existing `.state/` survives a
restart. See [release checklist](docs/RELEASE_CHECKLIST.md).

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_USER` | `AI` | Dedicated Foundry account name |
| `AI_PASSWORD` | required | Account password |
| `ADMIN_PASSWORD` | empty | Optional Foundry administrator password |
| `ALLOWED_SENDERS` | empty | Comma-separated user IDs (empty = all players) |
| `OPENCODE_BIN` | `opencode` | OpenCode V2 executable (major version 2 required) |
| `OPENCODE_MODEL` | example OpenRouter model | Model identifier |
| `OPENROUTER_API_KEY` | required for OpenRouter | Provider API key |
| `FOUNDRY_MCP_URL` | `http://127.0.0.1:8808/mcp` | MCP endpoint |
| `FOUNDRY_MCP_AUTH_B64` | example value | MCP Basic authentication value |
| `FOUNDRY_MCP_MODULE` | `foundry-vtt-mcp-server/src/foundry.mjs` | Module exporting `FoundrySession` |
| `POLL_MS` | `3000` | Chat polling interval in milliseconds |
| `MAX_REPLY` | `4000` | Maximum reply length |
| `RESET_MS` | `86400000` | Inactivity timeout for a conversation |
| `RESET_MSGS` | `1000` | Maximum messages before resetting a conversation |
| `MAX_CONCURRENT` | `3` | Maximum simultaneous players (1–16) |
| `OPENCODE_TIMEOUT_MS` | `600000` | Per-request execution budget in ms (30000–900000); no automatic replay on interruption |
| `CHAT_FILTER_MODE` | `auto` | Probe timestamp filtering (`off` forces full polling) |
| `CHAT_RESYNC_MS` | `120000` | Full chat rescan interval, in milliseconds |
| `CHAT_LOOKBACK_MS` | `120000` | Overlap for incremental chat queries, in milliseconds |
| `STATE_FILE` | `.state/bridge-state.json` | Local durable checkpoint file |
| `RULES_CITATION_MODE` | `enforce` | Validate rule citations before replying; `off` disables the guard |
| `RULES_ACCESS_ROLE` | `player` | Safe default for **manual** OpenCode runs; `listen.mjs` overrides this per real sender (never set it to `gm` globally) |

For a locally installed MCP server, an example module setting is:

```dotenv
FOUNDRY_MCP_MODULE=/opt/foundry-vtt-mcp-server/src/foundry.mjs
```

## Security and limitations

- Never commit `.env` or real credentials. `.gitignore` excludes `.env`.
- Use a dedicated Foundry account with only the access your group needs.
- Player requests require verified personal MCP identities and the isolated Bubblewrap runtime; no GM fallback. Verify the actual host using `docs/PLAYER_ISOLATION.md`.
- The citation gate verifies lookup provenance and page identity, but cannot
  establish semantic accuracy or detect every implicit rules question.
- The service example uses a dedicated, unprivileged system user. Its `.env`,
  `.state/`, and OpenCode home must be accessible to that account.
- On the first V2-only start, the bridge discards previously saved **V1**
  OpenCode session IDs. It retains the Foundry message checkpoints, so those
  old whispers are not replayed. Each player then starts a new V2 session.
- On the first start, existing chat messages are treated as history. After
  that, the bridge resumes new messages from individual per-sender checkpoints.
  Existing state files from the original global-checkpoint implementation are
  migrated automatically.
  Keep the `.state/` directory across deployments, and ensure the service
  account can write to it. The state may temporarily contain private pending replies; protect it.
- Persist intent before execution and reply before delivery. Do not replay uncertain mutations. Stable request markers limit duplicate whispers; exactly-once is not guaranteed. Persistent access or delivery failures require operator attention.
- The Foundry client never reconnects its socket, so the bridge watches its
  session. When the socket disconnects, or after two consecutive failed
  Foundry requests (such as `Timeout modifyDocument`), it closes the session
  and logs in again: at once, then after 1, 2, 4… seconds, up to 30 seconds
  between attempts (one attempt is abandoned after 60 seconds). After the new
  login it rereads the whole chat as on startup and resumes from the
  per-sender checkpoints, so whispers sent during the outage are answered
  once. Logs give the cause and the attempt count, never credentials. A
  request whose model run ends while Foundry is down receives the usual
  interruption notice rather than a replay. If the new login reaches another
  world or assistant account, the bridge exits so the service manager restarts it.
- The bridge first fetches the chat history and checks an actual timestamp
  query against it. Only if the returned IDs match does it enable incremental
  queries. It also performs a complete rescan every two minutes by default,
  and immediately falls back to full polling when a query fails or behaves
  unexpectedly. This prevents a permanently missed message if the MCP server
  does not support the optimization, although recovery of a missed message
  may be delayed until the next rescan.
- Unit tests use mocked Foundry and OpenCode interfaces. The separate
  read-only Foundry smoke test checks login and queries, but live whispers
  must still be verified before deployment.

If your Foundry/MCP version behaves unexpectedly, set `CHAT_FILTER_MODE=off`
in `.env` and restart the bridge. This immediately restores the previous
full-history polling behavior without resetting conversations or checkpoints.

## Automatic deployment

[`deploy/README.md`](deploy/README.md): a systemd timer deploys `main` every
5 minutes (fast-forward only, refuses hand-modified checkouts, `npm test`,
restart, health check, automatic rollback), and the one-time migration of an
existing copied installation to a git checkout.

## Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md) for the development workflow
and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community expectations.

## License

MIT — see [LICENSE](LICENSE).


### Model qualification for complex agent workflows

The model is selected with `OPENCODE_MODEL` in the local environment.
The example ERNIE free model has a 4096-token per-completion output budget
rather than the previous 500-token override; this accommodates larger tool
arguments without removing the bounded request deadline. This is not a
guarantee of provider reliability or a complete character build.

When comparing models, keep the same tool profile, permissions, citation
guard and request timeout. Use a fresh conversation per probe and run
the same read-only scenarios for each candidate: personal actor sheet,
official rule lookup, unauthorized actor/source access, and a complete
`build_actor` simulation. Verify the correlated private reply, actual
tool receipts, no state changes, and independently check the final answer
and planner readiness. Repeat each case, record elapsed time and errors,
and distinguish a failed or incomplete run from a passed run. A model
claiming success without a relevant successful tool call fails the probe.
Use a backed-up isolated world for any write/rollback scenarios.

Free providers can be rate-limited; a multi-tool request can consume many
provider calls. Do not silently switch to a paid model or automatically
retry an interrupted request that may have mutated Foundry.
