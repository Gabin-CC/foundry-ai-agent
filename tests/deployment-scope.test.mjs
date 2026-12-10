import test from "node:test";
import assert from "node:assert/strict";
import {deploymentScope} from "../lib/deployment-scope.mjs";
import {bindCheckpointIdentity,emptyState} from "../lib/checkpoint.mjs";
import {playerSandboxKey} from "../lib/player-sandbox.mjs";
import {matchesMcpIdentity} from "../lib/player-identity.mjs";
import {parseOpencodeEvents} from "../lib/opencode-events.mjs";
const env={BRIDGE_INSTANCE_ID:"staging-one",FOUNDRY_MCP_URL:"http://localhost:8808/mcp"};
test("clones with same Foundry IDs use distinct deployment scope and player homes",()=>{
  const a=deploymentScope(env),b=deploymentScope({...env,BRIDGE_INSTANCE_ID:"staging-two"});
  assert.notEqual(a,b);assert.notEqual(a,deploymentScope({...env,FOUNDRY_MCP_URL:"http://localhost:8809/mcp"}));
  assert.notEqual(playerSandboxKey("p","r","same",a),playerSandboxKey("p","r","same",b));
  const identity={worldId:"same",aiId:"ai",deploymentScope:a};
  const state=bindCheckpointIdentity(emptyState(),identity,{adoptLegacy:true});
  assert.throws(()=>bindCheckpointIdentity(state,{...identity,deploymentScope:b},{adoptLegacy:true}),/deployment scope/);
  assert.throws(()=>deploymentScope({...env,BRIDGE_INSTANCE_ID:""}),/BRIDGE_INSTANCE_ID/);
  assert.throws(()=>deploymentScope({...env,FOUNDRY_MCP_URL:"https://u:p@example.invalid/mcp"}),/credentials/);
});
test("previous world-bound checkpoint needs explicit migration and no hold",()=>{
  const old=bindCheckpointIdentity(emptyState(),{worldId:"same",aiId:"ai"},{adoptLegacy:true});
  const identity={...old.identity,deploymentScope:deploymentScope(env)};
  assert.throws(()=>bindCheckpointIdentity(old,identity),/Unbound/);
  assert.throws(()=>bindCheckpointIdentity({...old,reconciliationHolds:{p:{requestId:"r"}}},identity,{adoptLegacy:true}),/unresolved/);
  assert.deepEqual(bindCheckpointIdentity(old,identity,{adoptLegacy:true}).identity,identity);
});
test("exact player role is checked before model and new session cannot mix event IDs",()=>{
  const value={world:{id:"w"},connecte_en_tant_que:{id:"p",role:"joueur de confiance"}};
  assert.equal(matchesMcpIdentity(value,{sender:"p",audience:"player",worldId:"w",foundryRole:2}),true);
  assert.equal(matchesMcpIdentity(value,{sender:"p",audience:"player",worldId:"w",foundryRole:1}),false);
  assert.throws(()=>parseOpencodeEvents([{type:"text",sessionID:"ses_one",part:{text:"one"}},{type:"text",sessionID:"ses_two",part:{text:"two"}}].map(JSON.stringify).join("\n")),/different V2 session/);
});
