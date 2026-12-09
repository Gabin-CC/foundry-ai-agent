import test from "node:test";
import assert from "node:assert/strict";
import {FOCUSED_PLAYER,FOCUSED_GM,SHARED_RULES_ONLY,compareToolSurface,describeSurfaceMismatch} from "../lib/mcp-profile-acceptance.mjs";
test("reviewed profile counts are 22, 41 and 4",()=>{
  assert.equal(FOCUSED_PLAYER.length,22);
  assert.equal(FOCUSED_GM.length,41);
  assert.equal(SHARED_RULES_ONLY.length,4);
  for(const list of [FOCUSED_PLAYER,FOCUSED_GM,SHARED_RULES_ONLY])
    assert.equal(compareToolSurface([...list].reverse(),list).ok,true);
});
test("rejects extra legacy tools, missing tools and duplicates",()=>{
  const legacy=compareToolSurface([...FOCUSED_GM,"get_compendium_entry","rebuild_actor"],FOCUSED_GM);
  assert.equal(legacy.ok,false);
  assert.equal(legacy.count,43);
  assert.deepEqual(legacy.unexpected,["get_compendium_entry","rebuild_actor"]);
  assert.match(describeSurfaceMismatch("GM",legacy),/43\/41/);
  const missing=compareToolSurface(FOCUSED_PLAYER.filter(x=>x!=="complete_actor"),FOCUSED_PLAYER);
  assert.deepEqual(missing.missing,["complete_actor"]);
  assert.equal(missing.ok,false);
  const duplicate=compareToolSurface([...SHARED_RULES_ONLY,"next_page"],SHARED_RULES_ONLY);
  assert.deepEqual(duplicate.duplicates,["next_page"]);
  assert.equal(duplicate.ok,false);
  assert.equal(compareToolSurface(["rules_search"],SHARED_RULES_ONLY).ok,false);
});
