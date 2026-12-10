import { createHash } from "node:crypto";
import { mkdir, lstat, realpath } from "node:fs/promises";
import { accessSync, constants } from "node:fs";
import { join, isAbsolute, resolve } from "node:path";
import { playerEnvironment } from "./player-identity.mjs";

export function playerSandboxKey(sender, revision, worldId, deploymentScope) {
  if (typeof sender !== "string" || !sender || typeof revision !== "string" || !revision)
    throw new Error("Missing verified player identity or rules revision");
  if (worldId !== undefined && (typeof worldId !== "string" || !worldId.trim())) throw Error("Missing world identity");
  if(deploymentScope!==undefined && (!/^[a-f0-9]{64}$/.test(deploymentScope)||worldId===undefined))
    throw Error("Invalid deployment scope");
  const parts=worldId===undefined?[sender,revision]:[worldId,sender,revision];
  if(deploymentScope!==undefined)parts.unshift(deploymentScope);
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export function sandboxArgs({ home, project, command, argv }) {
  if (!isAbsolute(home) || !isAbsolute(project)) throw new Error("Sandbox paths must be absolute");
  if (argv !== undefined && (!Array.isArray(argv) || !argv.length || !argv.every(arg => typeof arg === "string") || !isAbsolute(argv[0]) || command !== undefined))
    throw new Error("Direct sandbox argv must be absolute and cannot be combined with a PTY command");
  if (argv === undefined && (typeof command !== "string" || !command)) throw new Error("Missing sandbox command");
  return ["--unshare-all", "--share-net", "--die-with-parent", "--new-session",
    "--cap-drop", "ALL", "--ro-bind", "/usr", "/usr",
    "--ro-bind-try", "/bin", "/bin", "--ro-bind-try", "/lib", "/lib",
    "--ro-bind-try", "/lib64", "/lib64", "--proc", "/proc", "--dev", "/dev",
    "--tmpfs", "/tmp", "--dir", "/etc",
    ...["/etc/ssl/certs", "/etc/hosts", "/etc/resolv.conf", "/etc/nsswitch.conf",
      "/etc/passwd", "/etc/group", "/etc/localtime"].flatMap(p => ["--ro-bind-try", p, p]),
    "--dir", "/home", "--bind", home, "/home/player", "--dir", "/work",
    "--ro-bind", join(project, "opencode.json"), "/work/opencode.json",
    "--ro-bind", join(project, "AGENTS.md"), "/work/AGENTS.md",
    "--chdir", "/work", "--", ...(argv ?? ["/usr/bin/script", "-q", "-e", "-c", command, "/dev/null"])];
}

export async function playerSandbox({ env, auth, sender, revision, project, command, argv, worldId, deploymentScope }) {
  const root = resolve(env.FOUNDRY_PLAYER_STATE_DIR || "/var/lib/foundry-agent/player-sessions");
  await mkdir(root, { recursive: true, mode: 0o700 });
  const home = join(root, playerSandboxKey(sender, revision, worldId, deploymentScope));
  await mkdir(home, { mode: 0o700 }).catch(error => { if (error.code !== "EEXIST") throw error; });
  for (const p of [root, home]) {
    const st = await lstat(p);
    if (!st.isDirectory() || st.isSymbolicLink() || (st.mode & 0o077) || await realpath(p) !== p ||
        (process.getuid && st.uid !== process.getuid()))
      throw new Error("Player state directory must be private, owned and not a symlink");
  }
  return { binary: "/usr/bin/bwrap", args: sandboxArgs({ home, project: resolve(project), command, argv }),
    env: { ...playerEnvironment(env, auth), PATH: "/usr/local/bin:/usr/bin:/bin",
      HOME: "/home/player", SHELL: "/bin/sh", TMPDIR: "/tmp", XDG_CONFIG_HOME: "/home/player/.config",
      XDG_DATA_HOME: "/home/player/.local/share", XDG_CACHE_HOME: "/home/player/.cache",
      XDG_STATE_HOME: "/home/player/.local/state" } };
}

export function playerBinary(env, { executable = path => { try { accessSync(path, constants.X_OK); return true; } catch { return false; } } } = {}) {
  const binary = env.OPENCODE_PLAYER_BIN || ["/usr/local/bin/opencode", "/usr/bin/opencode"].find(executable);
  if (!binary) throw new Error("No system-installed player OpenCode found; set OPENCODE_PLAYER_BIN");
  if (!/^\/usr\/(?:local\/)?bin\/[A-Za-z0-9._-]+$/.test(binary))
    throw new Error("OPENCODE_PLAYER_BIN must be a system-installed executable under /usr/bin or /usr/local/bin");
  return binary;
}
