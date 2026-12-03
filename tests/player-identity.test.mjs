import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { playerCredentials, playerEnvironment } from "../lib/player-identity.mjs";

test("player child gets only personal credentials, not GM secrets", () => {
  const env = playerEnvironment({ FOUNDRY_MCP_AUTH_B64: "gm", AI_PASSWORD: "secret", ADMIN_PASSWORD: "secret", FOUNDRY_PLAYER_AUTH_FILE: "/private", OPENCODE_MODEL: "model" }, "personal");
  assert.deepEqual(env, { OPENCODE_MODEL: "model", FOUNDRY_MCP_AUTH_B64: "personal", RULES_ACCESS_ROLE: "player" });
});
test("personal credentials fail closed for absent users and insecure file mode", async () => {
  const dir = await mkdtemp(join(tmpdir(), "foundry-player-"));
  try {
    const path = join(dir, "accounts.json");
    await writeFile(path, JSON.stringify({ alice: "YWxpY2U6cA==" }), { mode: 0o600 });
    assert.equal(await playerCredentials(path, "alice"), "YWxpY2U6cA==");
    assert.equal(await playerCredentials(path, "bob"), null);
    assert.equal(await playerCredentials(null, "alice"), null);
    await chmod(path, 0o644);
    await assert.rejects(playerCredentials(path, "alice"), /must not be readable/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
