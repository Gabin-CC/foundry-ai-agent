import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bindCheckpointIdentity, emptyState, loadState, saveState } from "../lib/checkpoint.mjs";
import { FoundryMessageBridge } from "../lib/bridge.mjs";
import { matchesMcpIdentity } from "../lib/player-identity.mjs";
import { playerSandboxKey } from "../lib/player-sandbox.mjs";
import { preparePlayerExecution } from "../lib/player-execution.mjs";

const identity={worldId:"staging-one",aiId:"ai"};
test("unbound checkpoint migration is explicit, preserves cursors and rejects unfinished journal",()=>{
  const state={...emptyState(),lastTimestamp:42,threads:{p:{id:"ses_old"}}};
  assert.throws(()=>bindCheckpointIdentity(state,identity),/Unbound/);
  const bound=bindCheckpointIdentity(state,identity,{adoptLegacy:true});
  assert.equal(bound.lastTimestamp,42);assert.deepEqual(bound.threads,{});
  assert.deepEqual(bound.identity,identity);
  assert.throws(()=>bindCheckpointIdentity(bound,{...identity,worldId:"other"},{adoptLegacy:true}),/another/);
  assert.throws(()=>bindCheckpointIdentity({...state,requestJournal:{p:{id:"pending"}}},identity,{adoptLegacy:true}),/unresolved/);
});
test("MCP account check verifies role and world, sandbox home differs across worlds",()=>{
  const value={world:{id:"staging-one"},connecte_en_tant_que:{id:"p",role:"joueur"}};
  assert.equal(matchesMcpIdentity(value,{sender:"p",audience:"player",worldId:"staging-one"}),true);
  assert.equal(matchesMcpIdentity(value,{sender:"p",audience:"player",worldId:"other"}),false);
  assert.equal(matchesMcpIdentity(value,{sender:"p",audience:"gm",worldId:"staging-one"}),false);
  assert.notEqual(playerSandboxKey("p","r","one"),playerSandboxKey("p","r","two"));
});
test("player preflight forwards world to verification and private home",async()=>{
  const result=await preparePlayerExecution({env:{},sender:"p",revision:"r",project:"/tmp",prompt:"test",worldId:"one"},
    {credentials:async()=>"synthetic",verify:async(_url,_auth,_sender,world)=>world==="one",binary:()=>"/usr/bin/opencode",
      sandbox:async options=>{assert.equal(options.worldId,"one");return {binary:"/usr/bin/bwrap"};}});
  assert.equal(result.execution.binary,"/usr/bin/bwrap");
});
test("bridge binds checkpoint, ignores own chat and resets exact-role changes",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"agent-identity-"));t.after(()=>rm(dir,{recursive:true,force:true}));
  const stateFile=join(dir,"state.json"), messages=[], sessions=[];
  let role=4;
  const build=(worldId="staging-one")=>new FoundryMessageBridge({stateFile,worldId,aiId:"ai",logger:{error(){}},
    fetchMessages:async()=>messages,getSenderInfo:async()=>({name:"P",role}),
    ask:async(_prompt,session)=>{sessions.push(session);return {text:"<p>ok</p>",sessionID:"ses_example"};},
    sendReply:async()=>{}});
  const bridge=build();await bridge.initialize();
  assert.deepEqual((await loadState(stateFile)).identity,identity);
  messages.push({_id:"one",timestamp:1,user:"p",content:"hello",whisper:["ai"]},
    {_id:"self",timestamp:2,user:"ai",content:"game card",whisper:["ai"]});
  await bridge.poll();await bridge.waitForIdle();
  role=3;messages.push({_id:"two",timestamp:3,user:"p",content:"again",whisper:["ai"]});
  await bridge.poll();await bridge.waitForIdle();
  assert.deepEqual(sessions,[undefined,undefined]);
  await assert.rejects(build("other").initialize(),/another Foundry world/);
  assert.deepEqual((await loadState(stateFile)).identity,identity);
});
