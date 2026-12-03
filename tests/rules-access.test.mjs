import assert from "node:assert/strict";
import { test } from "node:test";
import { accessRole, createMcpRulesSourceLister, createPlayerRulesRevision,
  rulesSourcesRevision } from "../lib/rules-access.mjs";

test("only GM and Assistant GM accounts get the GM rules audience", () => {
  assert.deepEqual([0, 1, 2, 3, 4, undefined].map(accessRole),
    ["player", "player", "player", "gm", "gm", "player"]);
});

test("the player revision depends on visible source ids, editions and corpus revision", () => {
  const a = rulesSourcesRevision([{ id: "srd" }, { id: "book-xphb.json", edition: "2024" }]);
  assert.equal(a, rulesSourcesRevision([{ id: "book-xphb.json", edition: "2024" }, { id: "srd" }]));
  assert.notEqual(a, rulesSourcesRevision([{ id: "book-xphb.json", edition: "2014" }, { id: "srd" }]));
  assert.notEqual(rulesSourcesRevision([{ id: "srd", revision: "a".repeat(64) }]), rulesSourcesRevision([{ id: "srd", revision: "b".repeat(64) }]));
  assert.throws(() => rulesSourcesRevision([{ id: "srd", revision: "a".repeat(64) }, { id: "book-xphb.json", revision: "b".repeat(64) }]), /Inconsistent/);
  assert.notEqual(a, rulesSourcesRevision([{ id: "srd" }, { id: "book-xphb.json" }, { id: "adventure-cos.json" }]));
  assert.throws(() => rulesSourcesRevision({ content: [] }), /Unexpected/);
});

test("the player revision is cached but fails closed on a refresh error", async () => {
  let now = 0, calls = 0, sources = [{ id: "srd" }], fail = false;
  const revision = createPlayerRulesRevision({ ttlMs: 1000, clock: () => now,
    listSources: async () => { calls++; if (fail) throw new Error("down"); return sources; } });
  const first = await revision();
  assert.equal(await revision(), first);
  assert.equal(calls, 1);
  now = 2000; sources = [{ id: "srd" }, { id: "adventure-cos.json" }];
  const second = await revision();
  assert.notEqual(second, first);
  now = 4000; fail = true;
  await assert.rejects(revision(), /down/, "a failed refresh must not resume old context");
  const cold = createPlayerRulesRevision({ listSources: async () => { throw new Error("down"); } });
  await assert.rejects(cold(), /down/, "without a known revision the message is retried later");
});

test("the MCP source lister requires the Foundry MCP URL", () => {
  assert.throws(() => createMcpRulesSourceLister({}), /FOUNDRY_MCP_URL/);
});

test("the MCP source lister calls rules_list_sources as a player and follows next_page", async t => {
  const { createServer } = await import("node:http");
  const { Server } = await import("@modelcontextprotocol/sdk/server/index.js");
  const { StreamableHTTPServerTransport } = await import("@modelcontextprotocol/sdk/server/streamableHttp.js");
  const { CallToolRequestSchema, ListToolsRequestSchema } = await import("@modelcontextprotocol/sdk/types.js");
  const seen = [];
  const http = createServer(async (req, res) => {
    seen.push({ audience: req.headers["x-rules-audience"], auth: req.headers.authorization });
    const server = new Server({ name: "fake-foundry", version: "1" }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [] }));
    server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
      const value = params.name === "rules_list_sources"
        ? { page: 1, pages: 2, curseur_suivant: "ab:2", contenu: [{ id: "srd" }] }
        : params.name === "next_page" && params.arguments.cursor === "ab:2"
          ? { page: 2, pages: 2, curseur_suivant: null, contenu: [{ id: "book-xphb.json" }] }
          : null;
      return value ? { content: [{ type: "text", text: JSON.stringify(value) }] }
        : { isError: true, content: [{ type: "text", text: "unexpected" }] };
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  });
  await new Promise(resolve => http.listen(0, "127.0.0.1", resolve));
  t.after(() => http.close());
  const list = createMcpRulesSourceLister({ url: `http://127.0.0.1:${http.address().port}/mcp`,
    authB64: Buffer.from("AI:secret").toString("base64") });
  assert.deepEqual(await list(), [{ id: "srd" }, { id: "book-xphb.json" }]);
  assert.ok(seen.length > 0);
  assert.ok(seen.every(item => item.audience === "player" && item.auth === `Basic ${Buffer.from("AI:secret").toString("base64")}`));
});
