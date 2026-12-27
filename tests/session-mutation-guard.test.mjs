import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createSessionMutationGuard, operationIdentity, readOnlyCall } from "../lib/session-mutation-guard.mjs";
const identity={world:"world",sender:"player",principal:"player",role:"player",conversation:"conversation",request:"request",revision:"revision"};
const catalog=new Map(["progress_actor","edit_actor","actor_sheet","roll","unclassified","send_chat"].map(name=>[name,{name,inputSchema:{properties:name==="unclassified"?{}:{operation_id:{type:"string"}}}}]));
const ack=(id,status="acknowledged")=>({content:[{type:"text",text:"{}"}],_meta:{"foundry/operation":{id,status}}});
async function setup(t,overrides={}){
 const root=await mkdtemp(join(tmpdir(),"agent-fence-"));t.after(()=>rm(root,{recursive:true,force:true}));
 const calls=[];let verified=true;
 const opts={root,identity,catalog,verify:async()=>verified,forward:async(name,args)=>{calls.push({name,args});return ack(args.operation_id);},...overrides};
 return {opts,calls,setVerified:v=>{verified=v;},guard:await createSessionMutationGuard(opts)};
}
const write={actor:"synthetic",level:2,apply:true};
test("canonical operation identity binds world, sender, principal, role, revision and conversation",()=>{
 const id=operationIdentity(identity,"progress_actor",write);
 assert.equal(id,operationIdentity(identity,"progress_actor",{apply:true,level:2,actor:"synthetic",operation_id:"model-ignored"}));
 for(const field of ["world","sender","principal","role","conversation","request","revision"])
  assert.notEqual(id,operationIdentity({...identity,[field]:"different"},"progress_actor",write));
 assert.notEqual(id,operationIdentity(identity,"progress_actor",{...write,level:3}));
});
test("duplicate after restart is not forwarded, including fresh model ID",async t=>{
 const {guard,opts,calls}=await setup(t);
 assert.equal((await guard.call("progress_actor",{...write,operation_id:"model-first"})).isError,undefined);
 assert.equal(calls[0].args.operation_id,operationIdentity(identity,"progress_actor",write));
 const restarted=await createSessionMutationGuard(opts);
 assert.equal((await restarted.call("progress_actor",{...write,operation_id:"model-second"})).isError,true);
 assert.equal(calls.length,1);
 assert.equal((await restarted.call("progress_actor",{...write,level:3,operation_id:"model-first"})).isError,true);
 assert.equal(calls.length,1);
 assert.equal((await restarted.call("progress_actor",{...write,level:3})).isError,undefined);
 assert.equal(calls.length,2);
});
test("role mismatch is checked before forwarding and cannot clear persistent uncertainty",async t=>{
 const {guard,opts,calls,setVerified}=await setup(t);
 setVerified(false);assert.equal((await guard.call("progress_actor",write)).isError,true);assert.equal(calls.length,0);
 setVerified(true);await guard.seal();
 const changed=await createSessionMutationGuard({...opts,identity:{...identity,role:"gm",principal:"assistant",conversation:"new"}});
 assert.equal((await changed.call("progress_actor",write))._meta["foundry/operation"].status,"uncertain");
 assert.equal(calls.length,0);
 const other=await createSessionMutationGuard({...opts,identity:{...identity,sender:"other",principal:"other"}});
 assert.equal((await other.call("progress_actor",write)).isError,undefined);
 assert.equal(calls.length,1);
});
test("lost, malformed, mismatched and uncertain replies quarantine mutations across restart",async t=>{
 for(const response of [()=>{throw Error("transport lost");},()=>({content:[]}),()=>ack("wrong-id"),id=>ack(id,"uncertain"),id=>({...ack(id),isError:true})]){
  const calls=[];
  const {opts,guard}=await setup(t,{forward:async(name,args)=>{calls.push(name);return name==="actor_sheet"?{content:[]}:response(args.operation_id);}});
  const first=await guard.call("progress_actor",write);
  assert.equal(first._meta["foundry/operation"].status,"uncertain");
  assert.equal(await guard.uncertain(),true);
  assert.equal((await guard.call("edit_actor",{actor:"synthetic",apply:true})).isError,true);
  assert.deepEqual(await guard.call("actor_sheet",{actor:"synthetic"}),{content:[]});
  const restart=await createSessionMutationGuard({...opts,identity:{...identity,conversation:"new"}});
  assert.equal((await restart.call("roll",{formula:"1d20"})).isError,true);
  assert.deepEqual(calls,["progress_actor","actor_sheet"]);
 }
});
test("explicit previews read; unknown mutation without operation contract and chat are refused",async t=>{
 const {guard,calls}=await setup(t);
 assert.equal(readOnlyCall("progress_actor",{apply:false}),true);
 assert.equal(readOnlyCall("progress_actor",{apply:true}),false);
 assert.equal(readOnlyCall("rest",{}),false);
 await guard.call("progress_actor",{...write,apply:false,operation_id:"model-test"});
 assert.equal(calls[0].args.operation_id,undefined);
 assert.equal((await guard.call("unclassified",{})).isError,true);
 assert.equal((await guard.call("send_chat",{})).isError,true);
 assert.equal(calls.length,1);
});
test("in-flight mutation is fenced and a response loss seal survives acknowledgement",async t=>{
 let release,started;
 const entered=new Promise(ok=>{started=ok;});
 const wait=new Promise(ok=>{release=ok;});
 const {guard,opts}=await setup(t,{forward:async(_name,args)=>{started();await wait;return ack(args.operation_id);}});
 const first=guard.call("progress_actor",write);
 await entered;
 assert.equal((await guard.call("edit_actor",{actor:"synthetic",apply:true})).isError,true);
 await guard.seal();release();await first;
 assert.equal(await guard.uncertain(),true);
 const restarted=await createSessionMutationGuard(opts);
 assert.equal((await restarted.call("progress_actor",{...write,level:3})).isError,true);
});

test("new trusted chat request permits intentional identical operation, unless fenced",async t=>{
 const {guard,opts,calls}=await setup(t);
 assert.equal((await guard.call("roll",{formula:"1d20"})).isError,undefined);
 const next=await createSessionMutationGuard({...opts,identity:{...identity,request:"new-request"}});
 assert.equal((await next.call("roll",{formula:"1d20"})).isError,undefined);
 assert.notEqual(calls[0].args.operation_id,calls[1].args.operation_id);
});
test("upstream acknowledgement alone does not clear pending delivery on restart",async t=>{
 const {guard,opts,calls}=await setup(t);
 assert.equal((await guard.call("progress_actor",write,{deferDelivery:true})).isError,undefined);
 assert.equal(await guard.uncertain(),true);
 assert.equal((await guard.call("progress_actor",{...write,level:3})).isError,true);
 const restarted=await createSessionMutationGuard(opts);
 assert.equal((await restarted.call("progress_actor",{...write,level:3})).isError,true);
 await guard.finishDelivery(false);
 assert.equal(await guard.uncertain(),true);
 assert.equal(calls.length,1);
});

test("matching operation ID receipt is persisted separately, never exposed in public trace",async t=>{
 const {guard,opts,calls}=await setup(t);
 const reply=await guard.call("progress_actor",write);
 const id=calls[0].args.operation_id;
 assert.equal(reply._meta["foundry/operation"].id,id);
 const [dir]=await readdir(opts.root);
 const receipt=JSON.parse(await readFile(join(opts.root,dir,id+".receipt.json"),"utf8"));
 assert.deepEqual(receipt,{version:1,id,status:"acknowledged"});
 assert.equal(await guard.uncertain(),false);
});
test("disconnect before forwarding seals even while identity verification awaits",async t=>{
 let release,entered;
 const started=new Promise(ok=>entered=ok),wait=new Promise(ok=>release=ok);
 const {guard,calls,opts}=await setup(t,{verify:async()=>{entered();await wait;return true;}});
 const action=guard.call("progress_actor",write,{deferDelivery:true});
 await started;await guard.finishDelivery(false);release();
 assert.equal((await action)._meta["foundry/operation"].status,"uncertain");
 assert.equal(calls.length,0);
 const restarted=await createSessionMutationGuard(opts);
 assert.equal(await restarted.uncertain(),true);
});
test("new tool with advertised operation_id is still not authorized",async t=>{
 const {guard,calls}=await setup(t,{catalog:new Map([["future",{inputSchema:{properties:{operation_id:{type:"string"}}}}]])});
 assert.equal((await guard.call("future",{})).isError,true);
 assert.equal(calls.length,0);
});

test("missing and mismatched receipts persist sanitized observations under generated operation ID",async t=>{
 for(const [response,status] of [[{content:[]},"missing"],[{content:[],_meta:{"foundry/operation":{id:"not-our-receipt",status:"acknowledged"}}},"mismatch"]]){
  const {guard,opts}=await setup(t,{forward:async()=>response});
  const result=await guard.call("progress_actor",write);
  const id=result._meta["foundry/operation"].id;
  const [dir]=await readdir(opts.root);
  const receipt=await readFile(join(opts.root,dir,id+".receipt.json"),"utf8");
  assert.deepEqual(JSON.parse(receipt),{version:1,id,status});
  assert.equal(receipt.includes("not-our-receipt"),false);
  assert.equal(await guard.uncertain(),true);
 }
});
test("online snapshot restoration is denied before dispatch",async t=>{
 const {guard,calls}=await setup(t,{catalog:new Map([["snapshots",{inputSchema:{properties:{operation_id:{type:"string"}}}}]])});
 assert.equal((await guard.call("snapshots",{action:"restore"})).isError,true);
 assert.equal(await guard.uncertain(),false);
 assert.equal(calls.length,0);
});

const refusal = (id, text = "Foundry error: [native_pre_execution_refused] No spell slot") => ({
  isError: true, content: [{type:"text", text}], _meta: {"foundry/operation": {id,status:"not_started"}}
});

test("a confirmed refusal remains an error, prevents replay and allows a different request after delivery", async t => {
  let sent = 0;
  const { guard, opts } = await setup(t, { forward: async (name,{operation_id:id}) =>
    ++sent === 1 ? refusal(id) : ack(id) });
  const result = await guard.call("roll",{formula:"1d20"},{deferDelivery:true});
  assert.equal(result.isError,true);
  assert.equal(result._meta["foundry/operation"].status,"not_started");
  assert.equal(await guard.uncertain(),true);
  await guard.finishDelivery(true);
  assert.equal(await guard.uncertain(),false);
  assert.match((await guard.call("roll",{formula:"1d20"})).content[0].text,/Duplicate/);
  const reopened = await createSessionMutationGuard({...opts,identity:{...identity,conversation:"new",request:"new"}});
  assert.equal(await reopened.uncertain(),false);
  assert.equal((await reopened.call("roll",{formula:"1d6"})).isError,undefined);
  assert.equal(sent,2);
});

test("conflicting, scoped, uncorrelated and undelivered refusals keep the fence", async t => {
  for (const bad of [
    () => refusal("wrong-id"), id => refusal(id,"Foundry error: [native_pre_execution_refused] response lost"), id => refusal(id,"Foundry error: unqualified"),
    id => refusal(id,"Foundry error: [native_mutation_uncertain]"),
    id => ({...refusal(id), structuredContent:{status:"committed"}}),
    id => ({...refusal(id), content:[]}), id => ({...refusal(id),isError:false}),
    id => ({...refusal(id), _meta:{"foundry/operation":{id,status:"not_started",scope:"native_boot"}}}),
    id => ({...refusal(id), content:[...refusal(id).content,{type:"text",text:"partial"}]})
  ]) {
    const {guard,opts}=await setup(t,{forward:async (_,args)=>bad(args.operation_id)});
    assert.equal((await guard.call("roll",{}))._meta["foundry/operation"].status,"uncertain");
    assert.equal(await (await createSessionMutationGuard(opts)).uncertain(),true);
  }
  const {guard,opts}=await setup(t,{forward:async (_,args)=>refusal(args.operation_id,"Erreur Foundry : [native_pre_execution_refused] emplacement absent")});
  const result=await guard.call("roll",{},{deferDelivery:true});
  assert.equal(result._meta["foundry/operation"].status,"not_started");
  await guard.finishDelivery(false);
  assert.equal(await (await createSessionMutationGuard(opts)).uncertain(),true);
});

test("GM loot requires an upgraded MCP and an exact executable preview", async t => {
  const tool = {inputSchema:{properties:{operation_id:{type:"string"}}}};
  const calls = [];
  const {guard}=await setup(t,{identity:{...identity,role:"gm"},catalog:new Map([["give_loot",tool]]),
    requireExecutablePreviews:true,correlateReadReceipts:true,forward:async (_,args)=>{
      calls.push(args);
      return args.apply ? ack(args.operation_id) : {content:[{type:"text",text:'{"status":"preview","pret":true}'}]};
    }});
  const args={actor:"Actor",currency:{gp:5}};
  assert.equal((await guard.call("give_loot",{...args,apply:false})).isError,true);
  assert.equal(calls.length,0);
  tool.inputSchema.$comment="foundry:loot-preview-v1";
  assert.equal((await guard.call("give_loot",{...args,apply:true})).isError,true);
  assert.equal((await guard.call("give_loot",{...args,apply:false})).isError,undefined);
  assert.equal((await guard.call("give_loot",{...args,currency:{gp:7},apply:true})).isError,true);
  assert.equal((await guard.call("give_loot",{...args,apply:true})).isError,undefined);
  assert.equal(calls.length,2);
});

test("the pinned MCP client advertises the same loot contract through the SDK", async () => {
  const { TOOLS } = await import("foundry-vtt-mcp-server/src/tool-definitions.mjs");
  const { ListToolsResultSchema } = await import("@modelcontextprotocol/sdk/types.js");
  const { tools } = ListToolsResultSchema.parse({tools:TOOLS});
  const loot = tools.find(t=>t.name==="give_loot");
  assert.equal(loot.inputSchema.$comment,"foundry:loot-preview-v1");
  assert.equal(loot.inputSchema.properties.apply.default,false);
});
