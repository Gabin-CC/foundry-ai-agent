import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {FoundryMessageBridge} from "../lib/bridge.mjs";
import {loadState,saveState} from "../lib/checkpoint.mjs";
import {releaseHold} from "../lib/reconciliation-hold.mjs";

test("interrupted request persists a sender hold across restart and never queues new requests for replay",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"hold-"));t.after(()=>rm(dir,{recursive:true,force:true}));
  const stateFile=join(dir,"state.json"), messages=[],calls=[],replies=[];
  const opts={stateFile,worldId:"staging",aiId:"ai",usersById:{p:{name:"P",role:2},q:{name:"Q",role:2}},
    fetchMessages:async()=>messages,logger:{error(){}},sendReply:async(sender,html,id,receipt)=>replies.push({sender,html,id,receipt}),
    ask:async(prompt,session,{sender})=>{calls.push(sender);if(calls.length===1)throw Error("lost");return {sessionID:"ses_ok",text:"<p>ok</p>"};}};
  const add=(id,sender,timestamp)=>messages.push({_id:id,user:sender,timestamp,content:"request",whisper:["ai"]});
  let bridge=new FoundryMessageBridge(opts);await bridge.initialize();
  add("first","p",1);await bridge.poll();await bridge.waitForIdle();
  assert.equal((await loadState(stateFile)).reconciliationHolds.p.requestId,"first");
  bridge=new FoundryMessageBridge(opts);await bridge.initialize();
  add("second","p",2);add("other","q",3);await bridge.poll();await bridge.waitForIdle();
  assert.deepEqual(calls,["p","q"]);
  assert.equal(replies.find(x=>x.id==="second").receipt.status,"reconciliation_required");
  let state=await loadState(stateFile);
  const scope={worldId:"staging",aiId:"ai",sender:"p",requestId:"first",verified:true};
  assert.throws(()=>releaseHold(state,{...scope,requestId:"wrong"}));
  assert.throws(()=>releaseHold(state,{...scope,worldId:"wrong"}));
  assert.throws(()=>releaseHold(state,{...scope,verified:false}));
  assert.throws(()=>releaseHold({...state,requestJournal:{q:{id:"pending"}}},scope));
  state=releaseHold(state,scope);await saveState(stateFile,state);
  bridge=new FoundryMessageBridge(opts);await bridge.initialize();
  await bridge.poll();await bridge.waitForIdle();assert.deepEqual(calls,["p","q"]);
  add("third","p",4);await bridge.poll();await bridge.waitForIdle();
  assert.deepEqual(calls,["p","q","p"]);
});
test("uncertain evidence survives a simultaneous sender role change",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"hold-role-"));t.after(()=>rm(dir,{recursive:true,force:true}));
  let role=4;const messages=[],replies=[];
  const bridge=new FoundryMessageBridge({stateFile:join(dir,"state.json"),aiId:"ai",worldId:"w",logger:{error(){}},
    fetchMessages:async()=>messages,getSenderInfo:async()=>({name:"P",role}),
    ask:async()=>{role=2;return {transactionUncertain:true,text:"private GM result",sessionID:"ses_x"};},
    sendReply:async(_s,html)=>replies.push(html)});
  await bridge.initialize();messages.push({_id:"one",timestamp:1,user:"p",content:"act",whisper:["ai"]});
  await bridge.poll();await bridge.waitForIdle();
  assert.equal((await loadState(join(dir,"state.json"))).reconciliationHolds.p.reason,"transaction_uncertain");
  assert.doesNotMatch(replies[0],/private GM result/);
});
