import assert from "node:assert/strict";
import { test } from "node:test";
import { isSensitiveTrackedPath, validateRelease, validateMcpPin } from "../lib/release-check.mjs";

const valid = {
  version: "0.2.0",
  lockVersion: "0.2.0",
  changelog: "# Changelog\n\n## [0.2.0] - Unreleased\n",
  notes: "# Foundry AI Agent v0.2.0\n",
  trackedPaths: [".env.example", "README.md", "lib/bridge.mjs"]
};

test("release metadata and safe tracked files pass", () => {
  assert.deepEqual(validateRelease(valid), []);
});

test("version mismatch or missing release notes is caught", () => {
  assert.match(validateRelease({ ...valid, lockVersion: "0.1.0" })[0], /versions disagree/);
  assert.match(validateRelease({ ...valid, notes: "# Wrong release\n" })[0], /notes title/);
  assert.match(validateRelease({ ...valid, changelog: "# Changelog\n" })[0], /missing version/);
});

test("sensitive local state and credential paths are rejected", () => {
  for (const path of [".env", ".env.prod", ".state/bridge-state.json", "credentials/private.key", "cert.pem", ".or_key"]) {
    assert.equal(isSensitiveTrackedPath(path), true, `${path} should be rejected`);
  }
  assert.equal(isSensitiveTrackedPath(".env.example"), false);
  assert.deepEqual(validateRelease({ ...valid, trackedPaths: ["README.md", ".state/state.json"] }).length, 1);
});

test("MCP pin matches package spec, lockfile and reference version", () => {
  const name = "foundry-vtt-mcp-server", pin = "a".repeat(40);
  const spec = "git+https://example.invalid/repo.git#" + pin;
  const manifest = {dependencies:{[name]:spec}};
  const lock = {packages:{"":{dependencies:{[name]:spec}},["node_modules/"+name]:{resolved:spec,version:"2.0.0"}}};
  const reference = {mcp_client_commit:pin,mcp_client_package_version:"2.0.0"};
  assert.deepEqual(validateMcpPin(manifest,lock,reference),[]);
  assert.equal(validateMcpPin(manifest,lock,{...reference,mcp_client_commit:"b".repeat(40)}).length,1);
  assert.equal(validateMcpPin(manifest,lock,{...reference,mcp_client_package_version:"1.0.0"}).length,1);
  assert.equal(validateMcpPin(manifest,{packages:{}},reference).length,1);
});
