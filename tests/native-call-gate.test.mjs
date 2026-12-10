import test from "node:test";
import assert from "node:assert/strict";
import {NativeCallGate,RECONCILE_NOTICE,classifyHookResult,potentiallyMutating} from "../lib/native-call-gate.mjs";
const call=(id,tool="foundry_use_item",input={actor:"a",item:"b"})=>({sessionID:"session",id,tool,input,codemode:false});
const done=(event,value)=>({...event,status:"completed",result:{content:[{type:"text",text:JSON.stringify(value)}]}});
test("parallel or repeated mutating calls are blocked; distinct authorized steps remain possible",()=>{
  const g=new NativeCallGate(),a=call("a");
  assert.equal(g.before(a).allow,true);
  assert.equal(g.before(call("b")).allow,false);
  assert.equal(g.before(call("read","foundry_actor_sheet")).allow,true);
  assert.equal(g.after(done(a,{status:"used"})).outcome,"committed_reported");
  assert.equal(g.before(call("c","foundry_use_item",{item:"b",actor:"a"})).allow,false);
  assert.equal(g.before(call("d","foundry_use_item",{actor:"a",item:"other"})).allow,true);
});
test("native decision discovery is not treated as a committed action",()=>{
  const g=new NativeCallGate(),a=call("a");
  assert.equal(g.before(a).allow,true);
  assert.equal(g.after(done(a,{status:"decision_required",step:{key:"activity:b"}})).outcome,"no_write_reported");
  assert.equal(g.before(call("b","foundry_use_item",{actor:"a",item:"b",activity:"c"})).allow,true);
});
test("uncertain, partial or unknown acknowledgements latch; allowed reads remain possible",()=>{
  for(const value of [{status:"error",actor:{partial:true}},{status:"unrecognized"},{outcome:"uncertain"}]){
    const g=new NativeCallGate(),a=call("a");
    assert.equal(g.before(a).allow,true);assert.equal(g.after(done(a,value)).held,true);
    assert.equal(g.before(call("b")).reason,RECONCILE_NOTICE);
    assert.equal(g.before(call("read","foundry_actor_sheet")).allow,true);
  }
  const g=new NativeCallGate(),a=call("a");g.before(a);
  assert.equal(g.after({...a,status:"error",error:{message:"timeout"}}).held,true);
  assert.equal(classifyHookResult("foundry_give_loot",done(call("x"),{added:1})),"uncertain");
});
test("session and Code Mode are rejected; unknown tools default to potential mutation",()=>{
  const g=new NativeCallGate();
  assert.equal(g.before(call("read","foundry_actor_sheet")).allow,true);
  assert.equal(g.before({...call("a"),sessionID:"other"}).allow,false);
  assert.equal(g.before({...call("a"),codemode:true}).allow,false);
  assert.equal(potentiallyMutating("foundry_future_tool",{}),true);
  assert.equal(potentiallyMutating("foundry_snapshots",{action:"restore",dry_run:true}),true);
});
