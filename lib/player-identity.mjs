import { open } from "node:fs/promises";
import { constants } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export async function playerCredentials(path, sender) {
  if (!path || !sender) return null;
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile() || (info.mode & 0o077)) throw new Error("Player credentials file must not be readable by group or others");
    const values = JSON.parse(await handle.readFile("utf8"));
    const value = values && Object.hasOwn(values, sender) ? values[sender] : null;
    return typeof value === "string" && /^[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : null;
  } finally { await handle.close(); }
}

export function playerEnvironment(env, auth) {
  const permitted = ["PATH", "HOME", "LANG", "LC_ALL", "TERM", "TMPDIR", "OPENCODE_MODEL", "OPENROUTER_API_KEY", "FOUNDRY_MCP_URL"];
  return { ...Object.fromEntries(permitted.filter(k => env[k] !== undefined).map(k => [k, env[k]])),
    FOUNDRY_MCP_AUTH_B64: auth, RULES_ACCESS_ROLE: "player" };
}

export async function verifyPlayerIdentity(url, auth, sender) {
  const client = new Client({ name: "foundry-player-identity", version: "1" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: "Basic " + auth, "X-Rules-Audience": "player" } }
    }), { timeout: 15000 });
    const result = await client.callTool({ name: "world_info", arguments: {} }, undefined, { timeout: 15000 });
    if (result.isError) return false;
    const value = JSON.parse(result.content.find(c => c.type === "text").text);
    const info = value.connecte_en_tant_que || value.connected_as;
    return info?.id === sender && ["joueur", "joueur de confiance", "player", "trusted player"].includes(String(info.role).toLowerCase());
  } finally { await client.close().catch(() => {}); }
}
