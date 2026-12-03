// Run as the actual agent service user, never as root. No Foundry writes,
// provider calls, or real credential values are needed.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { playerSandbox, playerSandboxKey, playerBinary } from "../lib/player-sandbox.mjs";
import { shellQuote, parseOpencodeVersion } from "../lib/opencode-cli.mjs";

if (process.getuid?.() === 0) throw new Error("Run the preflight as the agent service account");
const dir = await mkdtemp(join(tmpdir(), "foundry-player-probe-"));
const sender = "probe-" + randomUUID(), revision = "probe";
const project = resolve(process.env.AGENT_DIR || process.cwd());
const root = resolve(process.env.FOUNDRY_PLAYER_STATE_DIR || "/var/lib/foundry-agent/player-sessions");
const secret = join(dir, "host-only");
const home = join(root, playerSandboxKey(sender, revision));
try {
  await writeFile(secret, "synthetic host secret", { mode: 0o600 });
  const commands = [
    "test ! -e " + shellQuote(secret),
    "test ! -e " + shellQuote(join(project, ".env")),
    "test ! -e " + shellQuote("/proc/" + process.pid + "/environ"),
    "test -r /work/opencode.json",
    "test -w /home/player",
    "exec " + shellQuote(playerBinary(process.env)) + " --version"
  ];
  const launch = await playerSandbox({ env: { ...process.env, AGENT_DIR: project,
    FOUNDRY_PLAYER_STATE_DIR: root, OPENROUTER_API_KEY: undefined },
    auth: "probe-only", sender, revision, project, command: commands.join(" && ") });
  const result = await promisify(execFile)(launch.binary, launch.args,
    { env: launch.env, cwd: project, timeout: 30000, maxBuffer: 128 * 1024 });
  const version = parseOpencodeVersion(result.stdout);
  if (version.major !== 2) throw new Error("Player OpenCode must be V2");
  console.log("Player sandbox preflight OK: OpenCode " + version.version + ", host file and PID hidden");
} finally {
  await rm(dir, { recursive: true, force: true });
  await rm(home, { recursive: true, force: true });
}
