import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { playerSandbox, playerSandboxKey, playerBinary } from "../lib/player-sandbox.mjs";

test("player sandbox mounts only isolated state and public project config", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-player-sandbox-"));
  try {
    const env = { FOUNDRY_PLAYER_STATE_DIR: root, HOME: "/gm/home", PATH: "/gm/bin",
      FOUNDRY_MCP_AUTH_B64: "gm", AI_PASSWORD: "secret", OPENCODE_MODEL: "model" };
    const a = await playerSandbox({ env, auth: "player", sender: "alice", revision: "r1",
      project: "/opt/agent", command: "'opencode' 'run'" });
    const b = await playerSandbox({ env, auth: "other", sender: "bob", revision: "r1",
      project: "/opt/agent", command: "'opencode' 'run'" });
    assert.equal(a.binary, "/usr/bin/bwrap");
    assert.ok(a.args.includes("--unshare-all"));
    assert.ok(a.args.includes("--proc"));
    assert.equal(a.env.HOME, "/home/player");
    assert.equal(a.env.FOUNDRY_MCP_AUTH_B64, "player");
    assert.equal(a.env.AI_PASSWORD, undefined);
    assert.ok(!a.args.includes("/opt/agent") && !a.args.includes("/gm/home"));
    assert.notDeepEqual(a.args, b.args);
    assert.notEqual(playerSandboxKey("alice","r1"), playerSandboxKey("alice","r2"));
    assert.throws(() => playerSandboxKey("alice",null));
    assert.throws(() => playerBinary({ OPENCODE_PLAYER_BIN: "/gm/bin/opencode" }));
  } finally { await rm(root,{recursive:true,force:true}); }
});
