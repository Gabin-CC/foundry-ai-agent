import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { opencodeTimeoutMs } from "../lib/request-timeout.mjs";
test("complex requests get a bounded ten-minute default; explicit legacy budget remains available", () => {
  assert.equal(opencodeTimeoutMs(), 600000);
  assert.equal(opencodeTimeoutMs(""), 600000);
  for (const n of [30000, 120000, 600000, 900000]) assert.equal(opencodeTimeoutMs(String(n)), n);
  for (const v of ["0", "29999", "900001", "NaN", "Infinity", "1e5", "60000.5", "-1", " ", "99999999999999999999", null, 600000])
    assert.throws(() => opencodeTimeoutMs(v), /OPENCODE_TIMEOUT_MS/);
});
test("same configured bound reaches the actual execution path for both roles", () => {
  const listener = readFileSync(new URL("../listen.mjs", import.meta.url), "utf8");
  assert.match(listener, /opencodeTimeoutMs\(env\.OPENCODE_TIMEOUT_MS\)/);
  assert.match(listener, /await run\(execution\.binary, execution\.args,\s*\{[^}]*timeout: OPENCODE_TIMEOUT_MS \}/);
  assert.doesNotMatch(listener, /timeout:\s*120000\b/);
});
