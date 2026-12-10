# Player isolation deployment (breaking change)

GM requests continue to use the configured GM/Assistant GM account. Player
requests require their own Foundry Basic credentials, never the GM secret.
The bridge verifies the exact sender ID, role and current world through world_info.
GM requests also verify that the MCP identity is the dedicated listener account
in that world before running the model.

## Host preparation

- Install Linux bubblewrap (`apt install bubblewrap` on Debian), verify
  unprivileged user/PID namespaces are supported in the LXC. Do not weaken
  host isolation merely to make this work.
- Install OpenCode V2 system-wide, e.g. /usr/local/bin/opencode. The executable
  and its dependencies must be visible under /usr, /bin or /lib. Set
  OPENCODE_PLAYER_BIN if needed (e.g. /usr/bin/opencode on Debian); if empty,
  both standard paths are probed. No symlink is required. Do not bind the GM home or checkout.
- Create a service-owned mode-0700 player state directory outside the
  checkout, e.g. /var/lib/foundry-agent/player-sessions. Set
  FOUNDRY_PLAYER_STATE_DIR. Each sender and visible-source revision gets
  its own directory scoped to the current world; previous player session IDs are invalidated once.
- Provision FOUNDRY_PLAYER_AUTH_FILE as a service-owned mode-0600 JSON file
  outside the repository. Map Foundry user IDs to Base64 of their personal
  username:password. Base64 is not encryption. Never use a GM account or
  commit the file. No player credentials or sandbox means no player execution.
- Ensure OPENROUTER_API_KEY and OPENCODE_MODEL are set in the service
  environment. Other provider authentication is not passed through implicitly.

The sandbox mounts only the system runtime, basic DNS/CA configuration,
opencode.json and AGENTS.md as read-only, plus a private writable player home.
It uses a fresh PID namespace and does not mount the GM environment, home,
checkpoint, other players' sessions or host /proc. It keeps network access
for the provider and MCP: this is not network segmentation, and the host
must not expose unauthenticated privileged services on that network.
OpenCode's player tool permissions and MCP authorization remain mandatory.
No unsandboxed fallback is allowed. A sandbox launch error must be resolved
on the host, not by sharing credentials or relaxing mounts.

## Before enabling production player requests

Validate the sandbox as the actual service account in the LXC. Verify OpenCode
V2 launches, provider authentication works and the player cannot read host
.env, checkpoint or other session files. Then send a GM and a player whisper:
rules query, personal character access, GM-only source denial, cross-player
document denial, and role downgrade. Confirm that no player can invoke GM
tools. If namespaces are unavailable, leave player execution disabled until
a separate worker/service boundary is provisioned. Do not treat unit tests
as proof of host isolation.

### Read-only preflight

From the candidate checkout, as the actual agent service user (not root),
run `node scripts/check-player-sandbox.mjs` with the same
`AGENT_DIR`, `FOUNDRY_PLAYER_STATE_DIR` and `OPENCODE_PLAYER_BIN` settings.
It checks a synthetic host file, the agent .env path, host PID visibility,
private home writability and the real OpenCode binary version. It uses no
provider calls or Foundry mutations. Run it before enabling player requests;
then complete the real whisper checks above.

The preflight reports separate filesystem/PID, direct OpenCode version and
production PTY-launcher checks. ANSI and CRLF version output is supported;
missing or ambiguous version output fails closed. Set `OPENCODE_PLAYER_BIN`
to the real system executable if detection is inappropriate. A passed
preflight is not a passed personal-credential check or a real player whisper.

## Focused MCP profile acceptance

The agent follows the authenticated server's advertised tools, not a legacy
allowlist. Set `RECEIPT_TOOL_PROFILE=focused` for the read-only
`npm run smoke:acceptance` check when testing a server configured with
`MCP_TOOL_PROFILE=focused`. It checks actual personal player and GM discovery,
canonical progression/read tools, hidden maintenance tools and the existing
shared-GM rules-only boundary. It does not invoke mutating tools. Use the
isolated-world write acceptance separately before changing production defaults.

Focused acceptance checks the **exact** reviewed discovery contract (22 player,
43 GM/Assistant GM, and 4 shared-GM rules-only tools). It reports missing,
unexpected and duplicate tool names and fails on any mismatch, not just an
incorrect count. The check is not a runtime allowlist. When the MCP discovery
contract intentionally changes, review and update this acceptance reference.


### Player request diagnostics

A blocked player whisper still receives only the generic private refusal.
The service logs now identify a fixed, non-secret preflight stage:
`credentials_file`, `personal_credentials_missing`, `personal_identity`,
`personal_identity_mismatch`, `system_opencode`, or
`sandbox_configuration`. Inspect the actual service journal on the LXC;
never share the credential file. A successful direct personal MCP connection
from another client does not prove that the agent service has the same
personal credential or that its sandbox launches. OpenCode errors are logged
as fixed categories without prompts, secrets or provider stderr. No
unsandboxed fallback or automatic replay of uncertain actions is permitted.

The bridge, not the model, sends the final private reply. Both configured
OpenCode agents deny `foundry_send_chat`; test actual OpenCode enforcement
with a real whisper before claiming privacy. This is an application-level
defense, not a substitute for MCP authorization of raw documents and
action-generated chat.


### Live whisper receipts

Model MCP calls carry `X-Foundry-Bridge-Replies: 1` for the server-side
reply-only policy. Deploy the corresponding MCP implementation first. For
a dedicated AI account also configure the server-controlled
`MCP_BRIDGE_REPLY_ONLY_USER_IDS` restriction. Direct test clients (GM and
personal player) must remain able to whisper to the AI. The bridge's
Foundry socket reply is unaffected.

Private reply flags include a bounded receipt: fixed outcome, completed/error
tool names and reported error bits, no tool inputs, outputs, session IDs,
actor data or credentials. `verifyWhisperProbe` checks one exclusive
read-only test window for exactly one correlated private reply, no extra
AI message, and the required tool events. Collect all chronological pages
from the actual GM account; do not run concurrent probes or ordinary AI
requests in the same window. Independently validate the response's factual
content and unchanged actor state. A reported tool completion alone is not
proof that an operation was correct. Run tests as both GM and personal player,
then do complex write/rollback scenarios in a backed-up isolated world.


### Provision an actual player locally

Use the exact Foundry user ID, not the display name as the map key. With an
existing service-owned mode-0600 credential file, the local helper verifies
the supplied account against world_info (exact ID and player role) before
atomically updating that file, preserving other entries and ownership.
Run this on the host as an administrator, using the actual MCP URL and
credential-file path. Do not copy passwords into commands, tickets or chat.

```bash
cd /opt/foundry-ai-agent
read -rsp 'Personal Foundry password: ' pw; echo
printf '%s' "$pw" | node scripts/provision-player-auth.mjs \
  --file /etc/foundry-agent/player-auth.json \
  --sender <exact-16-character-user-id> --username '<Foundry user name>' \
  --url http://127.0.0.1:8808/mcp
unset pw
```

The password is read through stdin, not argv or environment. Use the actual
loopback MCP endpoint or HTTPS. An existing different credential requires
explicit `--replace`. A stale lock after an abrupt interruption requires
administrator inspection before removal. Credentials are reread on the
next whisper; no restart is needed solely for a file update.

### Complex request execution budget

`OPENCODE_TIMEOUT_MS` defaults to 600000 (10 minutes), with an allowed
range of 30000–900000. Existing deployments may explicitly override it in
their local .env. This changes neither sandbox isolation nor the
no-automatic-replay policy. An interrupted request still has uncertain
mutation status and must be inspected before retry.

The example systemd unit uses `KillMode=mixed` and
`TimeoutStopSec=960` to allow the bridge to drain on shutdown. Existing
installed units are not automatically replaced by updating the checkout:
review the actual service's drop-ins and stop budget separately, and
avoid restarting while a test is in progress. A longer budget is not
proof that a complex task will succeed; verify live whisper receipts.
