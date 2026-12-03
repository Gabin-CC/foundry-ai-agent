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
let stage = "configuration";
try {
  const binary = playerBinary(process.env);
  await writeFile(secret, "synthetic host secret", { mode: 0o600 });
  const base = { env: { ...process.env, AGENT_DIR: project,
    FOUNDRY_PLAYER_STATE_DIR: root, OPENROUTER_API_KEY: undefined, TERM: "dumb" },
    auth: "probe-only", sender, revision, project };
  const run = async opts => {
    const launch = await playerSandbox({ ...base, ...opts });
    return promisify(execFile)(launch.binary, launch.args,
      { env: launch.env, cwd: project, timeout: 30000, maxBuffer: 128 * 1024 });
  };
  stage = "filesystem and PID isolation";
  const checks = [
    "test ! -e " + shellQuote(secret),
    "test ! -e " + shellQuote(join(project, ".env")),
    "test ! -e " + shellQuote("/proc/" + process.pid + "/environ"),
    "test -r /work/opencode.json",
    "test -w /home/player",
    "test -x " + shellQuote(binary)
  ];
  await run({ argv: ["/bin/sh", "-ec", checks.join(" && ")] });
  console.log("PASS: sandbox filesystem/PID checks and executable path");
  stage = "direct OpenCode version";
  const direct = await run({ argv: [binary, "--version"] });
  const version = parseOpencodeVersion([direct.stdout, direct.stderr].filter(Boolean).join("\n"));
  if (version.major !== 2) throw new Error("Player OpenCode must be V2");
  console.log("PASS: direct OpenCode " + version.version);
  stage = "PTY OpenCode version (runtime launcher)";
  const pty = await run({ command: "exec " + shellQuote(binary) + " --version" });
  const ptyVersion = parseOpencodeVersion([pty.stdout, pty.stderr].filter(Boolean).join("\n"));
  if (ptyVersion.version !== version.version) throw new Error("PTY and direct versions disagree");
  console.log("PASS: runtime PTY OpenCode " + ptyVersion.version);
  console.log("Player sandbox preflight OK; no provider call or whisper tested");
} catch (error) {
  // Child-process errors can include the command and raw output. Do not dump
  // those into logs. The fixed stage identifies the failed boundary.
  const code = typeof error.code === "number" || /^[A-Z0-9_]+$/.test(String(error.code || "")) ? error.code : null;
  console.error("FAIL: player sandbox preflight at " + stage + (code ? " (code " + code + ")" : ""));
  if (stage.includes("version")) console.error("Check the installed executable and version output in this sandbox; an unparseable result is not a pass.");
  process.exitCode = 1;
} finally {
  await rm(dir, { recursive: true, force: true });
  await rm(home, { recursive: true, force: true });
}
