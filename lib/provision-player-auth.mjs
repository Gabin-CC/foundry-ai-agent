import { constants } from "node:fs";
import { open, lstat, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, join, isAbsolute } from "node:path";
import { verifyPlayerIdentity } from "./player-identity.mjs";

// Admin-only local tool. Never return or print the credential. Existing file
// ownership and unrelated accounts are preserved; never use GM credentials.
export async function provisionPlayerAuth({ path, sender, username, password, url, replace = false },
  { verify = verifyPlayerIdentity } = {}) {
  if (typeof path !== "string" || !isAbsolute(path) ||
      !/^[A-Za-z0-9]{16}$/.test(sender || "") ||
      typeof username !== "string" || !username || /[:\r\n\0]/.test(username) ||
      typeof password !== "string" || !password || /[\r\n\0]/.test(password) ||
      typeof url !== "string" || !url)
    throw new Error("Invalid provisioning parameters");
  const endpoint = new URL(url);
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password)
    throw new Error("Invalid MCP URL");
  // Basic auth over plain HTTP is only accepted on loopback.
  if (endpoint.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname))
    throw new Error("Use HTTPS or a loopback MCP endpoint");
  const auth = Buffer.from(username + ":" + password, "utf8").toString("base64");
  if (!await verify(endpoint.toString(), auth, sender))
    throw new Error("Personal identity or player role verification failed");
  const lockPath = path + ".provision.lock";
  const lock = await open(lockPath, "wx", 0o600);
  let handle, temporary;
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    const st = await handle.stat({ bigint: true });
    if (!st.isFile() || (st.mode & 0o777n) !== 0o600n)
      throw new Error("Credentials file must be a regular mode-0600 file");
    const accounts = JSON.parse(await handle.readFile("utf8"));
    if (!accounts || typeof accounts !== "object" || Array.isArray(accounts) ||
        Object.entries(accounts).some(([k,v]) => !/^[A-Za-z0-9]{16}$/.test(k) || typeof v !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(v)))
      throw new Error("Invalid existing credential map");
    if (Object.hasOwn(accounts, sender)) {
      if (accounts[sender] === auth) return { status:"already_configured" };
      if (!replace) throw new Error("Existing credential requires explicit replacement");
    }
    accounts[sender] = auth;
    temporary = await mkdtemp(join(dirname(path), ".player-auth-"));
    const next = join(temporary, "credentials.json");
    const output = await open(next, "wx", 0o600);
    try {
      await output.writeFile(JSON.stringify(accounts, null, 2) + "\n", "utf8");
      const outStat = await output.stat({ bigint: true });
      if (outStat.uid !== st.uid || outStat.gid !== st.gid)
        await output.chown(Number(st.uid), Number(st.gid));
      await output.chmod(0o600);
      await output.sync();
    } finally { await output.close(); }
    const current = await lstat(path, { bigint: true });
    if (current.dev !== st.dev || current.ino !== st.ino || current.mtimeNs !== st.mtimeNs ||
        current.ctimeNs !== st.ctimeNs)
      throw new Error("Credential file changed during provisioning");
    await rename(next, path);
    const directory = await open(dirname(path), constants.O_RDONLY | constants.O_DIRECTORY);
    try { await directory.sync(); } finally { await directory.close(); }
    return { status:"configured" };
  } finally {
    await handle?.close();
    if (temporary) await rm(temporary, { recursive:true, force:true });
    await lock.close();
    await rm(lockPath, { force:true });
  }
}
