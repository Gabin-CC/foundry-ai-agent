// Rules visibility as seen by the bridge. The Foundry MCP server owns the rules
// index and its access policy (rules for everyone vs GM-only books); OpenCode
// reaches it with the sender's audience in the X-Rules-Audience header. The
// bridge only needs the sender's audience and a fingerprint of what players
// can see, to drop a player conversation when a book becomes GM-only.
import { createHash } from "node:crypto";

export function accessRole(foundryRole) {
  return foundryRole === 3 || foundryRole === 4 ? "gm" : "player";
}

/** Order-independent fingerprint of visible source IDs, editions and corpus revision. */
export function rulesSourcesRevision(sources) {
  if (!Array.isArray(sources) || !sources.every(item => typeof item?.id === "string")) {
    throw new Error("Unexpected rules_list_sources result");
  }
  const records = new Map();
  const revisions = new Set();
  for (const item of sources) {
    if (item.revision !== undefined &&
        (typeof item.revision !== "string" || !/^[a-f0-9]{64}$/.test(item.revision)))
      throw new Error("Invalid rules source revision");
    revisions.add(item.revision ?? null);
    const record = JSON.stringify([item.id, item.edition ?? null, item.revision ?? null]);
    if (records.has(item.id) && records.get(item.id) !== record)
      throw new Error("Inconsistent rules source metadata");
    records.set(item.id, record);
  }
  if (revisions.size > 1) throw new Error("Inconsistent rules corpus revisions across pages");
  return createHash("sha256").update(JSON.stringify([...records.values()].sort())).digest("hex");
}

/**
 * Cached player revision. `listSources()` returns the player-visible
 * rules_list_sources result. A failed refresh must not resume a potentially
 * revoked conversation; the error propagates and the message is retried later.
 */
export function createPlayerRulesRevision({ listSources, ttlMs = 60000, clock = Date.now }) {
  let cached = null;
  let pending = null;
  return async () => {
    if (cached && clock() - cached.at < ttlMs) return cached.revision;
    pending ||= (async () => {
      try {
        const revision = rulesSourcesRevision(await listSources());
        cached = { revision, at: clock() };
        return revision;
      } catch (error) {
        cached = null;
        throw error;
      } finally { pending = null; }
    })();
    return pending;
  };
}

/** rules_list_sources as a player, through the same Foundry MCP endpoint as OpenCode. */
export function createMcpRulesSourceLister({ url, authB64, timeoutMs = 15000 }) {
  if (!url) throw new Error("FOUNDRY_MCP_URL is required to read the player rules sources");
  return async () => {
    const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
      import("@modelcontextprotocol/sdk/client/index.js"),
      import("@modelcontextprotocol/sdk/client/streamableHttp.js")
    ]);
    const headers = { "X-Rules-Audience": "player" };
    if (authB64) headers.Authorization = `Basic ${authB64}`;
    const client = new Client({ name: "foundry-ai-agent", version: "1" });
    const transport = new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } });
    const call = async (name, args) => {
      const result = await client.callTool({ name, arguments: args }, undefined, { timeout: timeoutMs });
      const text = result?.content?.find(item => item?.type === "text")?.text;
      if (result?.isError || typeof text !== "string") throw new Error(`${name} failed`);
      return JSON.parse(text);
    };
    try {
      await client.connect(transport, { timeout: timeoutMs });
      let value = await call("rules_list_sources", {});
      // A large reply is split by the MCP into JSON pages read with next_page.
      const sources = [];
      for (let i = 0; value && !Array.isArray(value) && Array.isArray(value.contenu); i++) {
        if (i >= 50) throw new Error("rules_list_sources has too many pages");
        sources.push(...value.contenu);
        value = value.curseur_suivant ? await call("next_page", { cursor: value.curseur_suivant }) : sources;
      }
      return value;
    } finally {
      await client.close().catch(() => {});
    }
  };
}
