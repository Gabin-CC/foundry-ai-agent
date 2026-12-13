import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { nativeE2eConfig, verifiedNativeIdentity, decodeNativeReply, readyToCommit } from "../lib/native-e2e-safety.mjs";
const env={E2E_STAGING:"1",FOUNDRY_MCP_URL:"http://127.0.0.1:8808/mcp",E2E_WORLD_ID:"disposable",
  E2E_GM_ID:"gm",E2E_PLAYER_ID:"player",E2E_GM_USER:"gm",E2E_PLAYER_USER:"player",E2E_GM_PASSWORD:"fictional",E2E_PLAYER_PASSWORD:"fictional"};
test("native e2e requires explicit staging opt-in even on loopback",()=>{
  for(const url of ["https://foundry.example.com/mcp","http://127.0.0.1:8808/mcp"]){
    const r=spawnSync(process.execPath,["scripts/check-native-e2e.mjs"],{env:{PATH:process.env.PATH,FOUNDRY_MCP_URL:url},encoding:"utf8"});
    assert.notEqual(r.status,0);assert.match(r.stderr,/Staging only/);
  }
});
test("staging config rejects incomplete or shared identities and plaintext remote",()=>{
  assert.equal(nativeE2eConfig(env).world,"disposable");
  assert.throws(()=>nativeE2eConfig({...env,E2E_WORLD_ID:""}),/Missing staging/);
  assert.throws(()=>nativeE2eConfig({...env,E2E_PLAYER_ID:"gm"}),/Distinct/);
  assert.throws(()=>nativeE2eConfig({...env,FOUNDRY_MCP_URL:"http://example.invalid/mcp"}),/HTTPS/);
});
test("staging identity verifies exact world, account, core and role",()=>{
  const cfg=nativeE2eConfig(env), value={world:{id:"disposable",system:"dnd5e",coreVersion:"14.371"},connecte_en_tant_que:{id:"gm",role:"MJ"}};
  assert.equal(verifiedNativeIdentity(value,cfg,"gm"),true);
  assert.equal(verifiedNativeIdentity(value,cfg,"player"),false);
  assert.equal(verifiedNativeIdentity({...value,world:{...value.world,id:"other"}},cfg,"gm"),false);
});
test("preview must be completed and error free, including later content blocks",()=>{
  const preview={content:[{type:"text",text:'{"status":"preview"}'}]};
  assert.equal(readyToCommit(decodeNativeReply(preview)),true);
  assert.equal(readyToCommit(decodeNativeReply({...preview,isError:true})),false);
  assert.equal(readyToCommit(decodeNativeReply({content:[...preview.content,{type:"text",text:"Mutation outcome requires reconciliation; write receipt retained: synthetic"}]})),false);
  assert.equal(readyToCommit(decodeNativeReply({content:[{type:"text",text:'{"status":"decision_required"}'}]})),false);
});

test("staging decoder refuses later structured timeout or uncertain receipt",()=>{
 const preview={content:[{type:"text",text:'{"status":"preview"}'},{type:"text",text:'{"status":"timeout"}'}]};
 assert.equal(readyToCommit(decodeNativeReply(preview,{toolName:"build_actor",mayMutate:false})),false);
 const committed={content:[{type:"text",text:'{"status":"committed"}'}],_meta:{"foundry/operation":{status:"uncertain"}}};
 assert.equal(decodeNativeReply(committed,{toolName:"build_actor"}).uncertain,true);
});
