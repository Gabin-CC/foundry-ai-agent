import { createHash } from "node:crypto";
import { mkdir, lstat, realpath } from "node:fs/promises";
import { join, isAbsolute, resolve } from "node:path";
import { playerEnvironment } from "./player-identity.mjs";

export function playerSandboxKey(sender, revision) {
  if (typeof sender !== "string" || !sender || typeof revision !== "string" || !revision)
    throw new Error("Missing verified player identity or rules revision");
  return createHash("sha256").update(JSON.stringify([sender, revision])).digest("hex");
}

export function sandboxArgs({ home, project, command }) {
  if (!isAbsolute(home) || !isAbsolute(project)) throw new Error("Sandbox paths must be absolute");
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
    "--chdir", "/work", "--", "/usr/bin/script", "-q", "-e", "-c", command, "/dev/null"];
}

export async function playerSandbox({ env, auth, sender, revision, project, command }) {
  const root = resolve(env.FOUNDRY_PLAYER_STATE_DIR || "/var/lib/foundry-agent/player-sessions");
  await mkdir(root, { recursive: true, mode: 0o700 });
  const home = join(root, playerSandboxKey(sender, revision));
  await mkdir(home, { mode: 0o700 }).catch(error => { if (error.code !== "EEXIST") throw error; });
  for (const p of [root, home]) {
    const st = await lstat(p);
    if (!st.isDirectory() || st.isSymbolicLink() || (st.mode & 0o077) || await realpath(p) !== p ||
        (process.getuid && st.uid !== process.getuid()))
      throw new Error("Player state directory must be private, owned and not a symlink");
  }
  return { binary: "/usr/bin/bwrap", args: sandboxArgs({ home, project: resolve(project), command }),
    env: { ...playerEnvironment(env, auth), PATH: "/usr/local/bin:/usr/bin:/bin",
      HOME: "/home/player", TMPDIR: "/tmp", XDG_CONFIG_HOME: "/home/player/.config",
      XDG_DATA_HOME: "/home/player/.local/share", XDG_CACHE_HOME: "/home/player/.cache",
      XDG_STATE_HOME: "/home/player/.local/state" } };
}

export function playerBinary(env) {
  const binary = env.OPENCODE_PLAYER_BIN || "/usr/local/bin/opencode";
  if (!/^\/usr\/(?:local\/)?bin\/[A-Za-z0-9._-]+$/.test(binary))
    throw new Error("OPENCODE_PLAYER_BIN must be a system-installed executable under /usr/bin or /usr/local/bin");
  return binary;
}
