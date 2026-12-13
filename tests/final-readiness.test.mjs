import test from "node:test";
import assert from "node:assert/strict";
import {nextFixtureChoice,startFixtureEquipment,fixtureInput} from "../lib/native-e2e-decisions.mjs";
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

import {mkdtemp,rm,readdir,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createSessionMutationGuard} from "../lib/session-mutation-guard.mjs";
import {classifyToolResult} from "../lib/transaction-outcome.mjs";
import {qualificationCases,G6_CASES,RECENTERED_CASES} from "../lib/p3-qualification.mjs";
import {inspectLive,qualifyReal} from "../lib/real-qualification.mjs";
const identity={world:"world",sender:"player",principal:"player",role:"player",conversation:"conversation",request:"request"};
const catalog=new Map(["actor_sheet","progress_actor"].map(name=>[name,{inputSchema:{properties:{operation_id:{type:"string"}}}}]));
async function guardSetup(t,forward){
 const root=await mkdtemp(join(tmpdir(),"f-readiness-"));t.after(()=>rm(root,{recursive:true,force:true}));
 const opts={root,identity,catalog,verify:async()=>true,forward,correlateReadReceipts:true};
 return {root,opts,guard:await createSessionMutationGuard(opts)};
}
test("gateway read ID is trusted, exact boot receipt observed durably; ordinary write remains possible",async t=>{
 let actual;
 const {root,guard}=await guardSetup(t,async(name,args)=>{
  if(name==="actor_sheet"){actual=args.operation_id;return envelope({id:actual,status:"acknowledged",scope:"native_boot"},{});}
  return envelope({id:args.operation_id,status:"acknowledged"},{status:"committed"});
 });
 await guard.call("actor_sheet",{actor:"a",operation_id:"untrusted-model"});
 assert.match(actual,/^read-/);assert.notEqual(actual,"untrusted-model");assert.equal(await guard.uncertain(),false);
 const [dir]=await readdir(root);
 const obs=JSON.parse(await readFile(join(root,dir,actual+".receipt.json"),"utf8"));
 assert.deepEqual(obs,{version:1,id:actual,status:"acknowledged",scope:"native_boot"});
 assert.equal((await guard.call("progress_actor",{actor:"a",apply:true})).isError,undefined);
});
test("lost cold read seals restart; pending intent exists before dispatch",async t=>{
 let entered,release;const sent=new Promise(r=>entered=r),wait=new Promise(r=>release=r);
 const {root,opts,guard}=await guardSetup(t,async()=>{entered();await wait;throw Error("lost");});
 const run=guard.call("actor_sheet",{actor:"a"});await sent;
 const [dir]=await readdir(root);
 assert.equal((await readdir(join(root,dir))).some(x=>x.endsWith(".pending.json")),true);
 const restarted=await createSessionMutationGuard(opts);
 assert.equal(await restarted.uncertain(),true);
 release();assert.equal((await run)._meta[key].status,"uncertain");
 assert.equal((await restarted.call("progress_actor",{actor:"a",apply:true})).isError,true);
});
test("metadata preview refusal blocks same tool without forwarding write; new executable preview clears refusal",async t=>{
 let allow=false,mutations=0;
 const {guard}=await guardSetup(t,async(name,args)=>{
  if(args.apply===false)return envelope(undefined,{status:"preview",...(allow?{}:{pret:false})});
  mutations++;return envelope({id:args.operation_id,status:"acknowledged"},{status:"committed"});
 });
 await guard.call("progress_actor",{actor:"a",apply:false});
 assert.equal((await guard.call("progress_actor",{actor:"a",apply:true})).isError,true);assert.equal(mutations,0);
 allow=true;await guard.call("progress_actor",{actor:"b",apply:false});
 assert.equal((await guard.call("progress_actor",{actor:"a",apply:true})).isError,true);assert.equal(mutations,0);
 await guard.call("progress_actor",{actor:"a",apply:false});
 assert.equal((await guard.call("progress_actor",{actor:"a",apply:true})).isError,undefined);assert.equal(mutations,1);
});
test("business receipt with boot scope keeps fence",async t=>{
 const {guard,opts}=await guardSetup(t,async(name,args)=>envelope({id:args.operation_id,status:"acknowledged",scope:"native_boot"},{status:"committed"}));
 assert.equal((await guard.call("progress_actor",{actor:"a",apply:true}))._meta[key].status,"uncertain");
 assert.equal(await (await createSessionMutationGuard(opts)).uncertain(),true);
});
test("metadata preview classified separately and boot diagnostic stays uncertain",()=>{
 assert.equal(classifyToolResult({status:"completed",output:{status:"preview",pret:false}},{toolName:"give_loot",mayMutate:false}).kind,"metadata_preview");
 assert.equal(classifyToolResult({status:"completed",output:"[native_boot_effects_uncertain] lost"},{toolName:"actor_sheet",mayMutate:false}).requiresReconciliation,true);
});
test("G6 profile adds explicit cases, never passes absent evidence",()=>{
 assert.equal(qualificationCases({qualificationProfile:"recentered-v2"}),G6_CASES);
 assert.equal(G6_CASES.length,RECENTERED_CASES.length+20);
 const report=qualifyReal({config:{qualificationProfile:"recentered-v2",model:"synthetic",agentCommit:"a".repeat(40),mcpCommit:"b".repeat(40),settingsHash:"c".repeat(64),timeoutMs:600000,identities:{gm:"gm",player:"player",ai:"ai"}},probes:[]});
 assert.equal(report.livePassed,false);assert.equal(report.g6Cases.length,G6_CASES.length);assert.ok(report.g6Cases.every(x=>x.status==="NOT RUN"));
});
test("G6 trace rejects missing/mismatched read receipts and never credits boot as mutation",()=>{
 const review={outcome:"pass",reviewer:"synthetic",evidence_ref:"synthetic"};
 const id="read-12345678-1234-1234-1234-123456789abc";
 const call={tool:"actor_sheet",mutation:false,supportsOperationId:true,forwarded:true,arguments:{actor:"a"},outcome:"success",gatewayOutcome:"success",evidence_ref:"synthetic",operationId:id,receipt:{id,status:"acknowledged",scope:"native_boot"},receiptReview:review};
 const live={traceReview:review,traceComplete:true,metrics:{costUsd:0},metricsReview:review,calls:[call]};
 assert.deepEqual(inspectLive(live,new Set(),{strict:true,contractV2:true}).failures,[]);
 assert.ok(inspectLive({...live,calls:[{...call,receipt:{...call.receipt,id:"wrong"}}]},new Set(),{strict:true,contractV2:true}).failures.includes("read_receipt_mismatch"));
 assert.ok(inspectLive({...live,calls:[{...call,tool:"progress_actor",mutation:true,arguments:{apply:true},operationId:"agent-"+"a".repeat(64)}]},new Set(),{strict:true,contractV2:true}).failures.includes("business_receipt_mismatch"));
});

test("later metadata-only preview blocks an earlier executable text block",()=>{
 const raw=envelope(undefined,{status:"preview"});
 raw.content.push({type:"text",text:JSON.stringify({status:"preview",apply_possible:false})});
 assert.equal(readyToCommit(decodeNativeReply(raw,{toolName:"progress_actor",mayMutate:false,operationId:id})),false);
});
test("not_started cannot be a successful business receipt",()=>{
 const raw=envelope({id,status:"not_started"},{status:"committed"});
 assert.equal(businessReceiptValid(raw,id,{successful:true}),false);
 assert.equal(decodeNativeReply(raw,{toolName:"progress_actor",operationId:id}).uncertain,true);
});
test("exact private fixture source UUIDs and pre-origin scores only",()=>{
 const uuid="Compendium.fixture.content.Item.0123456789abcdef";
 const input={sources:{class_source:uuid,species_source:uuid,background_source:uuid},abilities:{str:15,dex:13,con:14,int:10,wis:12,cha:8},answers:[{key:"synthetic",value:{size:"med"}}],loot_uuid:uuid};
 assert.deepEqual(fixtureInput(input),input);
 assert.throws(()=>fixtureInput({...input,sources:{...input.sources,class_source:"Fighter"}}));
 assert.throws(()=>fixtureInput({...input,abilities:{...input.abilities,str:20}}));
});

test("real gateway mode requires a fresh exact executable preview, even across a new guard",async t=>{
 let writes=0,preview=true;
 const {opts}=await guardSetup(t,async(name,args)=>{
  if(args.apply===false)return envelope(undefined,{status:"preview",...(preview?{}:{apply_possible:false})});
  writes++;return envelope({id:args.operation_id,status:"acknowledged"},{status:"committed"});
 });
 const guard=await createSessionMutationGuard({...opts,requireExecutablePreviews:true});
 const args={actor:"a",level:2};
 assert.equal((await guard.call("progress_actor",{...args,apply:true})).isError,true);
 preview=false;await guard.call("progress_actor",{...args,apply:false});
 assert.equal((await guard.call("progress_actor",{...args,apply:true})).isError,true);
 preview=true;await guard.call("progress_actor",{...args,apply:false});
 assert.equal((await guard.call("progress_actor",{...args,level:3,apply:true})).isError,true);
 const next=await createSessionMutationGuard({...opts,requireExecutablePreviews:true});
 assert.equal((await next.call("progress_actor",{...args,apply:true})).isError,true);
 assert.equal(writes,0);
 assert.equal((await guard.call("progress_actor",{...args,apply:true})).isError,undefined);
 assert.equal(writes,1);
 assert.equal((await guard.call("progress_actor",{...args,level:3,apply:true})).isError,true);
});

test("parallel observation cannot overlap a mutation or repopulate its preview",async t=>{
 let entered,release,hold=false,writes=0,reads=0;
 const enteredPromise=new Promise(r=>entered=r),wait=new Promise(r=>release=r);
 const {opts}=await guardSetup(t,async(name,args)=>{
  if(args.apply===false){
   reads++;if(hold){entered();await wait;}
   return envelope(undefined,{status:"preview"});
  }
  writes++;return envelope({id:args.operation_id,status:"acknowledged"},{status:"committed"});
 });
 const guard=await createSessionMutationGuard({...opts,requireExecutablePreviews:true});
 const args={actor:"a",level:2};
 await guard.call("progress_actor",{...args,apply:false});
 hold=true;const pending=guard.call("progress_actor",{...args,apply:false});await enteredPromise;
 const refused=await guard.call("progress_actor",{...args,apply:true});
 assert.equal(refused.isError,true);assert.match(refused.content[0].text,/Read or preview in progress/);
 assert.equal(writes,0);release();await pending;
 assert.equal(await guard.uncertain(),false);
 assert.equal((await guard.call("progress_actor",{...args,apply:true})).isError,undefined);
 assert.equal(writes,1);assert.equal(reads,2);
});
test("read is refused while mutation awaits transport or delivery",async t=>{
 let entered,release,reads=0;
 const sent=new Promise(r=>entered=r),wait=new Promise(r=>release=r);
 const {guard}=await guardSetup(t,async(name,args)=>{
  if(name==="actor_sheet"){reads++;return envelope(undefined,{});}
  entered();await wait;return envelope({id:args.operation_id,status:"acknowledged"},{status:"committed"});
 });
 const write=guard.call("progress_actor",{actor:"a",apply:true},{deferDelivery:true});await sent;
 assert.equal((await guard.call("actor_sheet",{actor:"a"})).isError,true);
 release();await write;
 assert.equal((await guard.call("actor_sheet",{actor:"a"})).isError,true);
 assert.equal(reads,0);await guard.finishDelivery(true);
 assert.equal((await guard.call("actor_sheet",{actor:"a"})).isError,undefined);
 assert.equal(reads,1);
});
test("correlated receipt cannot claim native boot on an unrelated read route",async t=>{
 const root=await mkdtemp(join(tmpdir(),"f-scope-"));t.after(()=>rm(root,{recursive:true,force:true}));
 const extra=new Map(catalog);extra.set("get_document",{inputSchema:{properties:{operation_id:{type:"string"}}}});
 const guard=await createSessionMutationGuard({root,identity,catalog:extra,verify:async()=>true,correlateReadReceipts:true,
  forward:async(name,args)=>envelope({id:args.operation_id,status:"acknowledged",scope:"native_boot"},{})});
 assert.equal((await guard.call("get_document",{type:"Actor",id:"a"}))._meta[key].status,"uncertain");
 assert.equal(await guard.uncertain(),true);
});
test("lost or empty correlated read reply stays uncertain even without receipt",async t=>{
 const {guard,opts}=await guardSetup(t,async()=>({content:[]}));
 assert.equal((await guard.call("actor_sheet",{actor:"a"}))._meta[key].status,"uncertain");
 assert.equal(await (await createSessionMutationGuard(opts)).uncertain(),true);
 assert.equal(decodeNativeReply({content:[]},{toolName:"actor_sheet",mayMutate:false,operationId:id}).uncertain,true);
});

test("public world read scope matches reviewed staging native write policy",async()=>{
 const {scopedBootAllowed}=await import("../lib/native-receipt.mjs");
 for(const [name,args] of [["gm_combat",{action:"status"}],["roll_table",{action:"show"}],["cards",{action:"list"}],["gm_music",{action:"list"}],["rest",{apply:false}]])assert.equal(scopedBootAllowed(name,args),true);
 for(const [name,args] of [["gm_combat",{action:"start"}],["roll_table",{action:"draw"}],["cards",{action:"draw"}],["gm_music",{action:"play"}],["rest",{apply:true}],["give_loot",{apply:false}],["gm_scene",{action:"list"}],["world_info",{}]])assert.equal(scopedBootAllowed(name,args),false);
});
