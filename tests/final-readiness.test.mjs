import test from "node:test";
import assert from "node:assert/strict";
import {nextFixtureChoice,startFixtureEquipment} from "../lib/native-e2e-decisions.mjs";
import {readReceiptValid,businessReceiptValid} from "../lib/native-receipt.mjs";
import {decodeNativeReply,readyToCommit} from "../lib/native-e2e-safety.mjs";
const id="read-12345678",key="foundry/operation";
const envelope=(r,value={status:"preview"})=>({content:[{type:"text",text:JSON.stringify(value)}],...(r===undefined?{}:{_meta:{[key]:r}})});
test("exact boot receipt never authorizes business commit",()=>{
 const r={id,status:"acknowledged",scope:"native_boot"};
 assert.equal(readReceiptValid(envelope(r),id),true);
 assert.equal(businessReceiptValid(envelope(r),id),false);
 for(const bad of [{...r,id:"other-1234"},{id,status:"acknowledged"},{...r,scope:"unknown"},{...r,status:"uncertain"},{...r,extra:true},null]){
  assert.equal(readReceiptValid(envelope(bad),id),false);
  assert.equal(decodeNativeReply(envelope(bad),{toolName:"build_actor",mayMutate:false,operationId:id}).uncertain,true);
 }
 assert.equal(readReceiptValid(envelope(undefined),id),true);
 assert.equal(decodeNativeReply(envelope(r,{status:"committed"}),{toolName:"build_actor",operationId:id}).uncertain,true);
});
test("metadata-only preview cannot authorize apply",()=>{
 for(const field of ["pret","apply_possible","source_certified"])assert.equal(readyToCommit(decodeNativeReply(envelope(undefined,{status:"preview",[field]:false}),{toolName:"give_loot",mayMutate:false,operationId:id})),false);
 assert.equal(readyToCommit(decodeNativeReply(envelope(undefined,{status:"preview",native_source_declared:{certified:false}}),{toolName:"build_actor",mayMutate:false,operationId:id})),true);
});
test("same Trait key extends exactly one offered choice and preserves prefix",()=>{
 const offer=(prefix,options)=>({status:"decision_required",step:{key:"trait",type:"Trait",native_decision_prefix:prefix,choices:[{kind:"native_next",count:null,options:options.map(key=>({key}))}]}});
 const before={earlier:{size:"med"}};
 const one=nextFixtureChoice(offer([],["a"]),before,{key:"trait",value:{chosen:["a"]}});
 assert.deepEqual(one,{...before,trait:{chosen:["a"]}});
 const two=nextFixtureChoice(offer(["a"],["b"]),one,{key:"trait",value:{chosen:["a","b"]}});
 assert.deepEqual(two.trait.chosen,["a","b"]);assert.deepEqual(one.trait.chosen,["a"]);
 for(const chosen of [["b"],["a"],["a","c"],["a","b","c"]])assert.throws(()=>nextFixtureChoice(offer(["a"],["b"]),one,{key:"trait",value:{chosen}}));
 assert.throws(()=>nextFixtureChoice(offer([],["b"]),one,{key:"trait",value:{chosen:["a","b"]}}));
});
test("starting equipment uses explicit mode and exact offered IDs",()=>{
 const first=startFixtureEquipment({status:"preview",starting_equipment:{status:"not_requested",sources:[{type:"class",entries:[{}]}]}},{},{key:"equipment:class",field:"mode",value:"equipment"});
 const ask={status:"decision_required",stage:"starting_equipment",decisions:[{key:"equipment:class",field:"group",options:[{id:"option"}]}]};
 assert.throws(()=>nextFixtureChoice(ask,first,{key:"equipment:class",field:"group",value:"other"}));
 assert.deepEqual(nextFixtureChoice(ask,first,{key:"equipment:class",field:"group",value:"option"}),{"equipment:class":{mode:"equipment",selections:{group:"option"}}});
});
