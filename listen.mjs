// Foundry chat -> OpenCode bridge (shared AI Assistant GM).
// See README.md for configuration and checkpoint/restart behavior.
import { execFile } from "node:child_process";
import { performance } from "node:perf_hooks";
import { join } from "node:path";
import { deploymentScope as computeDeploymentScope } from "./lib/deployment-scope.mjs";
import { preparePlayerExecution } from "./lib/player-execution.mjs";
import { verifyMcpIdentity } from "./lib/player-identity.mjs";
import { sendIdempotentReply } from "./lib/reply-delivery.mjs";
import { promisify } from "node:util";
import { FoundryMessageBridge } from "./lib/bridge.mjs";
import { ChatHistoryReader } from "./lib/chat-reader.mjs";
import { FoundryConnection, runPollCycle } from "./lib/foundry-connection.mjs";
import { loadFoundrySession } from "./lib/foundry-module.mjs";
import { parseOpencodeEvents } from "./lib/opencode-events.mjs";
import { checkOpencodeVersion, opencodeRunCommand } from "./lib/opencode-cli.mjs";
import { opencodeTimeoutMs } from "./lib/request-timeout.mjs";
import { createRulesReplyGuard } from "./lib/rules-guard.mjs";
import { accessRole, createMcpRulesSourceLister, createPlayerRulesRevision } from "./lib/rules-access.mjs";

const env = process.env;
// Distinguish intentionally cloned worlds even when IDs match, via operator scope.
const deploymentScope=computeDeploymentScope(env);
const AI_USER = env.AI_USER || "AI";
const AI_PASS = env.AI_PASSWORD || "";
const ADMIN_PASS = env.ADMIN_PASSWORD || "";
const ALLOW = (env.ALLOWED_SENDERS || "").split(",").map(s => s.trim()).filter(Boolean);
const OPENCODE = env.OPENCODE_BIN || "opencode";
const OPENCODE_TIMEOUT_MS = opencodeTimeoutMs(env.OPENCODE_TIMEOUT_MS);
const AGENT_DIR = env.AGENT_DIR || process.cwd();
const STATE_FILE = env.STATE_FILE || join(AGENT_DIR, ".state", "bridge-state.json");
const POLL_MS = Number(env.POLL_MS || 3000);
const MAX_REPLY = Number(env.MAX_REPLY || 4000);
const RESET_MS = Number(env.RESET_MS || 86400000);
const RESET_MSGS = Number(env.RESET_MSGS || 1000);
const MAX_CONCURRENT = Number(env.MAX_CONCURRENT || 3);
const CHAT_FILTER_MODE = env.CHAT_FILTER_MODE || "auto";
const CHAT_RESYNC_MS = Number(env.CHAT_RESYNC_MS || 120000);
const CHAT_LOOKBACK_MS = Number(env.CHAT_LOOKBACK_MS || 120000);
const RULES_CITATION_MODE = env.RULES_CITATION_MODE || "enforce";
// Rules visibility comes from the Foundry MCP server, which owns the index.
const playerRulesRevision = createPlayerRulesRevision({
  ttlMs: 0,
  listSources: createMcpRulesSourceLister({ url: env.FOUNDRY_MCP_URL, authB64: env.FOUNDRY_MCP_AUTH_B64 })
});

const run = promisify(execFile);

// Refuse unsupported OpenCode versions before logging in to Foundry. The
// bridge intentionally cannot run on V1 or adopt a V1 session ID.
const info = await checkOpencodeVersion(OPENCODE);
console.error(`[agent] verified OpenCode ${info.version} (V2 only); request timeout=${OPENCODE_TIMEOUT_MS}ms`);

// Foundry client from the pinned MCP source, or a configured local module.
const FoundrySession = await loadFoundrySession(env.FOUNDRY_MCP_MODULE);

// The OpenCode V2 CLI emits newline-delimited JSON inside this PTY.
async function askOpencode(prompt, sessionId, { role, sender, accessRevision } = {}) {
  const preflightStarted=performance.now();
  const access = accessRole(role);
  // V2 normally reuses a shared server whose MCP environment belongs to the
  // first caller. Use a private server for each request so a player's
  // X-Rules-Audience header can never be inherited from an earlier GM.
  let execution;
  if (access === "player") {
    const prepared=await preparePlayerExecution({env,sender,revision:accessRevision,project:AGENT_DIR,prompt,sessionId,worldId,deploymentScope,foundryRole:role});
    if(prepared.blocked){
      console.error("[agent] player preflight blocked at "+prepared.stage);
      return {blocked:true};
    }
    execution=prepared.execution;
  } else {
    // The configured GM MCP endpoint must be the same world and dedicated
    // assistant account as the raw Foundry listener. Never inherit another
    // identity merely because a provider or server is reachable.
    let verified = false;
    try {
      verified = await verifyMcpIdentity(env.FOUNDRY_MCP_URL, env.FOUNDRY_MCP_AUTH_B64,
        { sender: aiId, audience: "gm", worldId });
    } catch { /* fixed non-secret diagnostic below */ }
    if (!verified) {
      console.error("[agent] GM MCP preflight blocked at identity");
      return {blocked:true};
    }
    const command = opencodeRunCommand({ binary: OPENCODE, prompt, sessionId, standalone: true, agent: "foundry-gm" });
    execution = { binary: "script", args: ["-q", "-e", "-c", command, "/dev/null"],
      env: { ...process.env, RULES_ACCESS_ROLE: access } };
  }
  let result;
  const preflightMs=Math.round(performance.now()-preflightStarted);
  const executionStarted=performance.now();
  let heartbeat;
  try {
    const pending = run(execution.binary, execution.args,
      { cwd: AGENT_DIR, env: execution.env, maxBuffer: 16 * 1024 * 1024, timeout: OPENCODE_TIMEOUT_MS });
    heartbeat=setInterval(()=>{
      // V2.4.2 CLI emits terminal tool events only. Silence cannot identify
      // an in-flight MCP call or distinguish provider and native latency.
      console.error("[agent] OpenCode still running; elapsed_ms="+Math.round(performance.now()-executionStarted));
    },30000);
    heartbeat.unref();
    result=await pending;
  } catch (error) {
    // Classify only fixed categories; never print raw child errors or output.
    const kind=error?.killed?"interrupted_or_timeout":error?.code==="ERR_CHILD_PROCESS_STDIO_MAXBUFFER"?"output_limit":"process_failure";
    console.error("[agent] OpenCode execution: "+kind);
    throw new Error("OpenCode execution failed; no unsandboxed player fallback");
  } finally { if(heartbeat)clearInterval(heartbeat); }
  const raw = String(result.stdout || "").replace(/\x1b\[[0-9;]*m/g, "");
  const parsed = parseOpencodeEvents(raw, sessionId);
  if (!parsed.transactionUncertain && (!parsed.text || !parsed.sessionID)) {
    throw new Error("OpenCode V2 returned an incomplete result; retry after checking model and session state");
  }
  parsed.timings={preflightMs,cliExecutionMs:Math.round(performance.now()-executionStarted)};
  console.error("[agent] OpenCode result: "+JSON.stringify({
    preflightMs:parsed.timings.preflightMs,cliExecutionMs:parsed.timings.cliExecutionMs,
    toolEvents:parsed.toolTrace.length,traceTruncated:parsed.traceTruncated,
    observedSteps:parsed.usage.observedSteps,transactionUncertain:parsed.transactionUncertain
  }));
  return parsed;
}

const session = await FoundrySession.login(AI_USER, AI_PASS, { adminPassword: ADMIN_PASS });
if (!session) {
  console.error(`[agent] could not log in as ${AI_USER}`);
  process.exit(1);
}
const aiId = session.userId;
const worldId = session.world?.id;
if (typeof worldId !== "string" || !worldId.trim() || typeof aiId !== "string" || !aiId.trim()) {
  console.error("[agent] missing verified Foundry world/assistant identity");
  await session.close();
  process.exit(1);
}
const users = await session.doc("get", "User", { query: {} }).catch(() => []);
const usersById = {};
for (const user of users) usersById[user._id] = { name: user.name, role: user.role };
console.error(`[agent] connected as ${session.user?.name} (${aiId}); allowlist=[${ALLOW.join(",")}]`);

// The Foundry client never reconnects its socket: after a Foundry restart every
// request on this session times out. All later requests go through a connection
// that logs in again with bounded backoff, then rereads chat as on startup.
const foundry = new FoundryConnection({
  session,
  login: () => FoundrySession.login(AI_USER, AI_PASS, { adminPassword: ADMIN_PASS }),
  secrets: [AI_PASS, ADMIN_PASS],
  onReconnect: () => chatReader.reset()
});

const chatReader = new ChatHistoryReader({
  read: query => foundry.doc("get", "ChatMessage", { query }),
  filterMode: CHAT_FILTER_MODE,
  resyncMs: CHAT_RESYNC_MS,
  lookbackMs: CHAT_LOOKBACK_MS
});

const bridge = new FoundryMessageBridge({
  aiId, worldId, deploymentScope, adoptLegacyCheckpoint: env.BRIDGE_ADOPT_LEGACY_STATE === "1",
  usersById,
  getSenderInfo: async id => {
    const current = await foundry.doc("get", "User", { query: { _id: id } });
    const user = current.find(u => u._id === id);
    if (!user || ![1, 2, 3, 4].includes(user.role)) throw new Error("Sender permissions unavailable");
    return { name: user.name, role: user.role };
  },
  allowedSenders: ALLOW,
  stateFile: STATE_FILE,
  resetMs: RESET_MS,
  resetMsgs: RESET_MSGS,
  maxReply: MAX_REPLY,
  maxConcurrent: MAX_CONCURRENT,
  ask: askOpencode,
  getAccessRevision: playerRulesRevision,
  replyGuard: createRulesReplyGuard({ mode: RULES_CITATION_MODE }),
  fetchMessages: failedSince => chatReader.fetch(failedSince),
  sendReply: (toId, html, requestId, receipt) => sendIdempotentReply(foundry, aiId, toId, html, requestId,receipt)
});

try { await bridge.initialize(); }
catch (error) {
  // Checkpoint migration/mismatch is fatal; do not run OpenCode or poll.
  console.error("[agent] checkpoint unavailable or identity unverified; inspect state before startup");
  await foundry.close();
  process.exit(1);
}

let stopping = false;
let fatal = false;
let timer = null;
let closing = null;
function closeSession() {
  if (!closing) {
    closing = Promise.resolve().then(() => foundry.close()).catch(error => {
      console.error("[agent] error closing Foundry session", error);
    });
  }
  return closing;
}

async function loop() {
  timer = null;
  try {
    await runPollCycle({ connection: foundry, bridge });
  } catch (error) {
    // Another world or assistant account: restart to rerun the startup checks.
    console.error(`[agent] ${error.message}; exiting so the service manager restarts the bridge`);
    fatal = stopping = true;
  }
  if (stopping) {
    await bridge.waitForIdle();
    await closeSession();
    if (fatal) process.exit(1);
  }
  else timer = setTimeout(loop, POLL_MS);
}

function shutdown() {
  stopping = true;
  if (timer) {
    clearTimeout(timer);
    timer = null;
    void bridge.waitForIdle().then(closeSession);
  }
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
void loop();
