// The native end-to-end check runs only against a loopback (staging) MCP unless explicitly allowed.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

test("native e2e refuses a remote MCP URL without E2E_STAGING=1", () => {
  const r = spawnSync(process.execPath, ["scripts/check-native-e2e.mjs"], {
    env: { PATH: process.env.PATH, FOUNDRY_MCP_URL: "https://foundry.example.com/mcp" }, encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Staging only/);
});
