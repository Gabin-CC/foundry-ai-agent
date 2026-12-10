import test from "node:test";
import assert from "node:assert/strict";
import {verifyProbeConfig,verifyProbeSession,collectProbe} from "../lib/live-model-probe.mjs";
const config={model:"fixture",agentCommit:"a".repeat(40),mcpCommit:"b".repeat(40),settingsHash:"c".repeat(64),timeoutMs:30000,
  identities:{gm:"gm",player:"player",ai:"ai"}};
const manifest={config,worldId:"staging",caseId:"player-sheet",prompt:"Inspect <actor>",beforeHash:"d".repeat(64),
  operatorVerifiedIsolated:true,operatorVerifiedBackup:true,operatorVerifiedModel:true,operatorVerifiedExclusive:true};
const env={P3_STAGING:"1",P3_MODEL_RUN:"1",P3_PROVIDER_AUTHORIZED:"1",FOUNDRY_URL:"http://localhost:30001",P3_WORLD_ID:"staging"};
test("real-model launcher requires explicit authorization and exact staging identity",()=>{
  assert.equal(verifyProbeConfig(env,manifest).def.role,"player");
  assert.throws(()=>verifyProbeConfig({...env,P3_PROVIDER_AUTHORIZED:"0"},manifest),/authorization/);
  assert.throws(()=>verifyProbeConfig({...env,P3_WORLD_ID:"other"},manifest),/world ID/);
  const s={world:{id:"staging",system:"dnd5e",coreVersion:"14.371"},userId:"player",user:{role:2}};
  assert.equal(verifyProbeSession(s,"staging","player","player"),true);
  assert.equal(verifyProbeSession(s,"staging","player","gm"),false);
});
test("one real whisper is preceded by durable intent and yields an unreviewed capture",async()=>{
  const records=[],messages=[];let calls=0,now=100;
  const probe=await collectProbe({manifest,config,def:{id:"player-sheet",role:"player"},requestId:"0123456789abcdef",
    save:async r=>records.push(r),clock:()=>now,wait:async ms=>{now+=ms;},
    send:async d=>{assert.equal(records[0].phase,"intent");calls++;assert.match(d.content,/&lt;actor&gt;/);
      messages.push({...d,timestamp:100},{_id:"reply",author:"ai",whisper:["player"],timestamp:101,
        flags:{"foundry-ai-agent":{requestId:d._id}}});return [d];},
    read:async()=>messages});
  assert.equal(calls,1);assert.equal(records.at(-1).phase,"captured_unreviewed");
  assert.equal(probe.captureComplete,false);assert.equal(probe.freshSessionVerified,false);
});
test("lost whisper acknowledgement is retained without replay",async()=>{
  const records=[];let calls=0;
  await assert.rejects(collectProbe({manifest,config,def:{id:"player-sheet",role:"player"},requestId:"0123456789abcdef",
    save:async r=>records.push(r),send:async()=>{calls++;throw Error("lost");},read:async()=>[]}),/no replay/);
  assert.equal(calls,1);assert.equal(records.at(-1).phase,"send_uncertain");
});
