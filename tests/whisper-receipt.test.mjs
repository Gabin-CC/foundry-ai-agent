import {test} from "node:test";
import assert from "node:assert/strict";
import {verifyWhisperProbe} from "../lib/whisper-receipt.mjs";
const args={requestId:"req",senderId:"gm",aiId:"ai",requiredTools:["foundry_actor_sheet"]};
const request={_id:"req",author:"gm",whisper:["ai"],timestamp:1};
const reply={_id:"answer",author:"ai",whisper:["gm"],timestamp:2,flags:{"foundry-ai-agent":{requestId:"req",receipt:{status:"completed",toolTrace:[{name:"foundry_actor_sheet",status:"completed",reportedError:false}]}}}};
test("correlated private reply with tool evidence passes",()=>assert.equal(verifyWhisperProbe({...args,messages:[request,reply]}).ok,true));
test("public leak, duplicate reply, missing trace and blocked request all fail",()=>{
  for(const messages of [
    [request,reply,{_id:"public",author:"ai",whisper:[],timestamp:2}],
    [request,reply,{...reply,_id:"duplicate"}],
    [request,{...reply,flags:{"foundry-ai-agent":{requestId:"req"}}}],
    [request,{...reply,flags:{"foundry-ai-agent":{requestId:"req",receipt:{status:"blocked",toolTrace:[]}}}}]
  ])assert.equal(verifyWhisperProbe({...args,messages}).ok,false);
});
